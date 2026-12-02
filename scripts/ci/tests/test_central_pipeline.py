"""Tests for the central release pipeline and its profile.

`.github/ci/central-pipeline.py` builds the four production images and hands
them to the deploy gate; `.github/ci/central-profile.json` tells it what to
build and where to send it. Every release passes through both, so a mistake in
either one ships, or blocks, production.

Nothing here builds an image, opens a socket or runs ssh. Docker, git, ssh and
the GitHub API call are replaced with recorders.
"""
from __future__ import annotations

import importlib.util
import io
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from helpers import REPO_ROOT

PIPELINE_PATH = REPO_ROOT / ".github" / "ci" / "central-pipeline.py"
PROFILE_PATH = REPO_ROOT / ".github" / "ci" / "central-profile.json"

_spec = importlib.util.spec_from_file_location("central_pipeline", PIPELINE_PATH)
pipeline = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pipeline)

REVISION = "0123456789abcdef0123456789abcdef01234567"
BASELINE = "fedcba9876543210fedcba9876543210fedcba98"
SSH_CONFIG = "/srv/ci/runner/deploy-keys/ssh_config"


def real_profile() -> dict:
    return json.loads(PROFILE_PATH.read_text())


class Recorder:
    """Stands in for subprocess.run and keeps every command it was given."""

    def __init__(self, fail_on=None):
        self.commands: list[list[str]] = []
        self.fail_on = fail_on

    def __call__(self, command, **kwargs):
        command = [str(part) for part in command]
        self.commands.append(command)
        if self.fail_on and self.fail_on(command):
            raise subprocess.CalledProcessError(1, command)
        return subprocess.CompletedProcess(command, 0, b"", b"")


class ProfileContractTests(unittest.TestCase):
    """The committed profile must describe the images production runs."""

    @classmethod
    def setUpClass(cls):
        cls.profile = real_profile()

    def test_app_name_is_the_gate_key(self):
        self.assertEqual(self.profile["app"], "bossclinician")
        self.assertEqual(pipeline.safe_name(self.profile["app"]), "bossclinician")

    def test_builds_are_the_four_production_containers(self):
        # boss-app runs backend, frontend and gateway; boss-ai runs ai. The gate
        # maps each build name to a container, so a rename strands a container
        # on its old image.
        names = [build["name"] for build in self.profile["builds"]]
        self.assertEqual(sorted(names), ["ai", "backend", "frontend", "gateway"])
        self.assertEqual(len(names), len(set(names)))

    def test_every_build_input_exists_in_the_repository(self):
        for build in self.profile["builds"]:
            with self.subTest(build=build["name"]):
                pipeline.safe_name(build["name"])
                self.assertTrue(pipeline.local_path(REPO_ROOT, build["context"]).is_dir())
                self.assertTrue(pipeline.local_path(REPO_ROOT, build["dockerfile"]).is_file())

    def test_build_targets_are_stages_of_their_dockerfile(self):
        for build in self.profile["builds"]:
            if not build.get("target"):
                continue
            with self.subTest(build=build["name"]):
                dockerfile = (REPO_ROOT / build["dockerfile"]).read_text()
                self.assertRegex(dockerfile, rf"(?mi)^FROM\s+\S+\s+AS\s+{re.escape(build['target'])}\s*$")

    def test_api_and_web_images_come_from_one_dockerfile(self):
        # The API's server-rendered HTML names the browser bundle by hash, so
        # both images must be cut from the same build.
        builds = {build["name"]: build for build in self.profile["builds"]}
        self.assertEqual(builds["backend"]["dockerfile"], builds["frontend"]["dockerfile"])
        self.assertEqual(builds["backend"]["context"], builds["frontend"]["context"])
        self.assertEqual((builds["backend"]["target"], builds["frontend"]["target"]), ("api", "web"))
        self.assertEqual(builds["backend"]["arguments"], builds["frontend"]["arguments"])

    def test_web_images_carry_the_commit_as_their_release(self):
        # /api/health reports APP_RELEASE; the deploy is verified against it.
        for name in ("backend", "frontend"):
            build = next(b for b in self.profile["builds"] if b["name"] == name)
            self.assertEqual(build["arguments"]["APP_RELEASE"], "{revision}")

    def test_build_arguments_hold_no_secret(self):
        # The profile is public. Only the publishable Stripe key may appear.
        for build in self.profile["builds"]:
            for key, value in build.get("arguments", {}).items():
                with self.subTest(build=build["name"], argument=key):
                    self.assertRegex(key, r"^[A-Z][A-Z0-9_]*$")
                    self.assertNotRegex(str(value), r"(?i)^(sk|rk|whsec)_")
                    self.assertNotRegex(key, r"(?i)SECRET|PASSWORD|TOKEN|PRIVATE")
                    if key == "VITE_STRIPE_PUBLISHABLE_KEY":
                        self.assertTrue(str(value).startswith("pk_"))

    def test_deployment_target_is_a_gate_alias_for_this_app(self):
        # The host is an alias from the runner's ssh_config, never an address.
        # Which alias is a deployment decision, so only its shape is pinned.
        target = self.profile["deployment"]
        self.assertEqual(target["app"], self.profile["app"])
        self.assertRegex(target["host"], r"^ci-[A-Za-z0-9-]+$")

    def test_named_contexts_are_declared_and_pinned(self):
        declared = self.profile.get("named_contexts", {})
        for build in self.profile["builds"]:
            for name in build.get("named_contexts", []):
                self.assertIn(name, declared, build["name"])
        for name, specification in declared.items():
            with self.subTest(context=name):
                pipeline.safe_name(name)
                self.assertTrue(specification["source"].startswith("/"))
                pins = json.loads(pipeline.local_path(REPO_ROOT, specification["pins"]).read_text())["files"]
                self.assertTrue(pins)
                for filename, expected in pins.items():
                    self.assertRegex(filename, r"^[A-Za-z0-9][A-Za-z0-9_.-]*$")
                    self.assertRegex(expected["sha256"], r"^[0-9a-f]{64}$")
                    self.assertGreater(expected["bytes"], 0)

    def test_helper_pins_agree_with_the_dockerfile(self):
        # backend/Dockerfile re-checks each helper file by hash. A pin updated in
        # one place only fails the build on main, after every test has passed.
        pins = json.loads((REPO_ROOT / ".github/ci/aws-helper-pins.json").read_text())["files"]
        dockerfile = (REPO_ROOT / "backend/Dockerfile").read_text()
        for filename, expected in pins.items():
            self.assertIn(expected["sha256"], dockerfile, filename)

    def test_checks_are_complete_when_present(self):
        for check in self.profile.get("checks", []):
            for key in ("name", "image", "command"):
                self.assertTrue(check.get(key), f"check is missing {key}: {check}")


class ValidationTests(unittest.TestCase):
    def test_safe_name_accepts_service_names(self):
        for value in ("bossclinician", "backend", "boss-app", "aws_identity_helper", "a1"):
            self.assertEqual(pipeline.safe_name(value), value)

    def test_safe_name_rejects_anything_that_could_reach_a_shell_or_path(self):
        for value in ("", "Backend", "-rf", "../etc", "a b", "a;b", "a/b", "a:b", "_x"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                pipeline.safe_name(value)

    def test_local_path_stays_inside_the_repository(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve() / "repo"
            (root / "ai").mkdir(parents=True)
            (root.parent / "outside").mkdir()
            self.assertEqual(pipeline.local_path(root, "ai"), root / "ai")
            self.assertEqual(pipeline.local_path(root, "."), root)
            for escape in ("../outside", "ai/../../outside", str(root.parent / "outside")):
                with self.subTest(path=escape), self.assertRaisesRegex(ValueError, "escapes"):
                    pipeline.local_path(root, escape)

    def test_local_path_reports_a_missing_input(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, "Missing build input"):
                pipeline.local_path(Path(tmp).resolve(), "nowhere/Dockerfile")


class BuildTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.base = Path(self._tmp.name).resolve()
        self.root = self.base / "repo"
        self.root.mkdir()
        for relative in ("backend/Dockerfile", "ai/Dockerfile", "k8s/gateway.Dockerfile"):
            path = self.root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("FROM scratch\n")
        self.helper = self.root / "helper"
        self.helper.mkdir()

    def profile(self, **overrides) -> dict:
        profile = {
            "app": "bossclinician",
            "builds": [
                {"name": "backend", "context": ".", "dockerfile": "backend/Dockerfile", "target": "api",
                 "arguments": {"APP_RELEASE": "{revision}", "VITE_API_BASE": "/api"},
                 "named_contexts": ["aws_identity_helper"]},
                {"name": "ai", "context": "ai", "dockerfile": "ai/Dockerfile"},
            ],
        }
        profile.update(overrides)
        return profile

    def run_builds(self, profile, run=None):
        run = run or Recorder()
        receipt = pipeline.execute_checks(profile, self.root, REVISION, run, {"aws_identity_helper": self.helper})
        return receipt, run.commands

    def test_images_are_tagged_and_labelled_with_the_full_commit(self):
        receipt, commands = self.run_builds(self.profile())
        self.assertEqual(receipt["images"], [
            f"central-ci/bossclinician-backend:{REVISION}",
            f"central-ci/bossclinician-ai:{REVISION}",
        ])
        self.assertEqual(receipt["revision"], REVISION)
        self.assertEqual(receipt["app"], "bossclinician")
        self.assertEqual(len(commands), 2)
        for command, name in zip(commands, ("backend", "ai")):
            self.assertEqual(command[:2], ["docker", "build"])
            self.assertEqual(command[command.index("--label") + 1], f"org.opencontainers.image.revision={REVISION}")
            self.assertEqual(command[command.index("-t") + 1], f"central-ci/bossclinician-{name}:{REVISION}")

    def test_backend_build_command(self):
        _, commands = self.run_builds(self.profile())
        backend = commands[0]
        self.assertEqual(backend[backend.index("-f") + 1], str(self.root / "backend/Dockerfile"))
        self.assertEqual(backend[backend.index("--target") + 1], "api")
        arguments = [backend[i + 1] for i, part in enumerate(backend) if part == "--build-arg"]
        self.assertEqual(arguments, [f"APP_RELEASE={REVISION}", "VITE_API_BASE=/api"])
        self.assertEqual(backend[backend.index("--build-context") + 1], f"aws_identity_helper={self.helper}")
        # The build context is the last argument, and it is the repository root.
        self.assertEqual(backend[-1], str(self.root))

    def test_plain_build_has_no_target_arguments_or_extra_context(self):
        _, commands = self.run_builds(self.profile())
        ai = commands[1]
        for flag in ("--target", "--build-arg", "--build-context", "--network", "--secret"):
            self.assertNotIn(flag, ai)
        self.assertEqual(ai[-1], str(self.root / "ai"))

    def test_a_short_or_malformed_revision_is_refused(self):
        for revision in ("0123456", REVISION.upper(), REVISION + "0", "main"):
            with self.subTest(revision=revision), self.assertRaisesRegex(ValueError, "full Git commit SHA"):
                pipeline.execute_checks(self.profile(), self.root, revision, Recorder(), {})

    def test_an_invalid_build_argument_name_is_refused(self):
        profile = self.profile()
        profile["builds"][0]["arguments"] = {"app_release": "x"}
        with self.assertRaisesRegex(ValueError, "Invalid build argument name"):
            self.run_builds(profile)

    def test_a_dockerfile_outside_the_repository_is_refused(self):
        profile = self.profile()
        profile["builds"][1]["dockerfile"] = "../Dockerfile"
        (self.base / "Dockerfile").touch()
        with self.assertRaisesRegex(ValueError, "escapes"):
            self.run_builds(profile)

    def test_checks_run_before_any_build(self):
        profile = self.profile(checks=[{"name": "unit", "image": "node:24-alpine", "directory": "backend",
                                         "command": "npm ci && npm test"}])
        _, commands = self.run_builds(profile)
        self.assertEqual([command[1] for command in commands], ["run", "build", "build"])
        check = commands[0]
        self.assertIn("--rm", check)
        self.assertEqual(check[check.index("-v") + 1], f"{self.root}:/repo")
        self.assertEqual(check[check.index("-w") + 1], "/repo/backend")
        self.assertEqual(check[-4:], ["node:24-alpine", "sh", "-ec", "npm ci && npm test"])

    def test_a_failing_check_stops_before_any_image_is_built(self):
        profile = self.profile(checks=[{"name": "unit", "image": "node:24-alpine", "command": "false"}])
        run = Recorder(fail_on=lambda command: command[:2] == ["docker", "run"])
        with self.assertRaises(subprocess.CalledProcessError):
            self.run_builds(profile, run)
        self.assertFalse([command for command in run.commands if command[:2] == ["docker", "build"]])

    def test_a_failing_build_stops_the_remaining_builds(self):
        run = Recorder(fail_on=lambda command: command[:2] == ["docker", "build"])
        with self.assertRaises(subprocess.CalledProcessError):
            self.run_builds(self.profile(), run)
        self.assertEqual(len(run.commands), 1)

    def test_runtime_check_runs_the_built_image_without_network(self):
        profile = self.profile()
        profile["builds"][1]["runtime_check"] = ["python", "-c", "import app.main"]
        _, commands = self.run_builds(profile)
        check = commands[-1]
        tag = f"central-ci/bossclinician-ai:{REVISION}"
        self.assertEqual(check[:6], ["docker", "run", "--rm", "--network", "none", "--entrypoint"])
        self.assertEqual(check[6:], ["python", tag, "-c", "import app.main"])


class ReleaseEntryTests(unittest.TestCase):
    def setUp(self):
        # main() installs a SIGTERM handler; put the original back afterwards.
        original = signal.getsignal(signal.SIGTERM)
        self.addCleanup(signal.signal, signal.SIGTERM, original)

    def invoke(self, ref, *extra):
        environment = {"GITHUB_SHA": REVISION, "GITHUB_REF": ref, "GITHUB_REPOSITORY": "CallSphere-LLC/bossclinician"}
        argv = ["central-pipeline.py", str(PROFILE_PATH), *extra]
        with patch.dict(os.environ, environment), patch.object(sys, "argv", argv), \
                patch.object(pipeline, "execute") as execute, patch.object(pipeline, "deploy") as deploy:
            execute.return_value = {"revision": REVISION, "app": "bossclinician", "checks": "passed", "images": []}
            with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"RUNNER_TEMP": tmp}), \
                    patch("sys.stdout", new_callable=io.StringIO):
                pipeline.main()
            return execute, deploy

    def test_only_main_may_build_release_images(self):
        for ref in ("refs/heads/move-biggestserver-20261201", "refs/pull/7/merge", "refs/tags/v1", ""):
            with self.subTest(ref=ref), self.assertRaisesRegex(ValueError, "Only main"):
                self.invoke(ref)

    def test_only_main_may_deploy(self):
        with self.assertRaisesRegex(ValueError, "Only main"):
            self.invoke("refs/heads/feature", "--deploy-only")

    def test_main_builds_without_deploying(self):
        execute, deploy = self.invoke("refs/heads/main")
        execute.assert_called_once()
        deploy.assert_not_called()

    def test_deploy_only_never_rebuilds(self):
        execute, deploy = self.invoke("refs/heads/main", "--deploy-only")
        execute.assert_not_called()
        deploy.assert_called_once()
        self.assertEqual(deploy.call_args.args[2], REVISION)


class FakeProducer:
    def __init__(self, command, returncode=0):
        self.command = [str(part) for part in command]
        self.stdout = io.BytesIO()
        self.returncode = returncode

    def wait(self):
        return self.returncode


class DeployTests(unittest.TestCase):
    """deploy(): what must be true before images leave the build host."""

    def deploy(self, *, profile=None, main_sha=REVISION, changed=("backend/src/routes/health.ts",),
               preflight=None, ancestor=True, save_code=0, gate_code=0):
        profile = profile or real_profile()
        state = {"deploy_enabled": True, "baseline_revision": BASELINE} if preflight is None else preflight
        calls = {"ssh": [], "git": [], "save": [], "api": []}

        def urlopen(request, timeout=None):
            calls["api"].append((request.full_url, dict(request.header_items())))
            return io.BytesIO(json.dumps({"sha": main_sha}).encode())

        def check_output(command, **kwargs):
            command = [str(part) for part in command]
            if command[0] == "ssh":
                calls["ssh"].append(command)
                return json.dumps(state)
            if command[:3] == ["git", "diff", "--name-only"]:
                calls["git"].append(command)
                return "".join(name + "\n" for name in changed)
            raise AssertionError(f"unexpected command: {command}")

        def run(command, **kwargs):
            command = [str(part) for part in command]
            if command[:2] == ["git", "merge-base"]:
                calls["git"].append(command)
                if not ancestor:
                    raise subprocess.CalledProcessError(1, command)
                return subprocess.CompletedProcess(command, 0)
            if command[0] == "ssh":
                calls["ssh"].append(command)
                self.assertIsNotNone(kwargs.get("stdin"), "the gate must receive the image archive on stdin")
                return subprocess.CompletedProcess(command, gate_code)
            raise AssertionError(f"unexpected command: {command}")

        def popen(command, **kwargs):
            producer = FakeProducer(command, save_code)
            calls["save"].append(producer.command)
            return producer

        environment = {"GITHUB_TOKEN": "test-token", "GITHUB_REPOSITORY": "CallSphere-LLC/bossclinician"}
        with patch.dict(os.environ, environment), \
                patch.object(pipeline.urllib.request, "urlopen", side_effect=urlopen), \
                patch.object(pipeline.subprocess, "check_output", side_effect=check_output), \
                patch.object(pipeline.subprocess, "run", side_effect=run), \
                patch.object(pipeline.subprocess, "Popen", side_effect=popen):
            try:
                pipeline.deploy(profile, REPO_ROOT, REVISION)
            except Exception as error:  # returned so a test can also inspect the calls
                return error, calls
        return None, calls

    def assert_nothing_was_sent(self, calls):
        self.assertEqual(calls["save"], [])
        self.assertFalse([command for command in calls["ssh"] if "deploy" in command or "deploy-migrate" in command])

    # --- the happy path ---------------------------------------------------

    def test_code_only_release_sends_the_four_images_to_the_configured_gate(self):
        profile = real_profile()
        error, calls = self.deploy(profile=profile)
        self.assertIsNone(error)
        host = profile["deployment"]["host"]
        self.assertEqual(calls["ssh"], [
            ["ssh", "-F", SSH_CONFIG, host, "preflight", "bossclinician", REVISION],
            ["ssh", "-F", SSH_CONFIG, host, "deploy", "bossclinician", REVISION],
        ])
        self.assertEqual(calls["save"], [["docker", "save", *[
            f"central-ci/bossclinician-{name}:{REVISION}" for name in ("backend", "frontend", "ai", "gateway")
        ]]])

    def test_the_commit_is_compared_with_main_on_github_first(self):
        _, calls = self.deploy()
        url, headers = calls["api"][0]
        self.assertEqual(url, "https://api.github.com/repos/CallSphere-LLC/bossclinician/commits/main")
        self.assertEqual(headers["Authorization"], "Bearer test-token")

    def test_the_baseline_must_be_an_ancestor_and_is_the_diff_base(self):
        _, calls = self.deploy()
        self.assertIn(["git", "merge-base", "--is-ancestor", BASELINE, REVISION], calls["git"])
        self.assertIn(["git", "diff", "--name-only", BASELINE, REVISION], calls["git"])

    # --- refusals ---------------------------------------------------------

    def test_a_superseded_commit_is_refused_before_contacting_the_gate(self):
        error, calls = self.deploy(main_sha="f" * 40)
        self.assertIsInstance(error, ValueError)
        self.assertIn("newer main commit", str(error))
        self.assertEqual(calls["ssh"], [])
        self.assert_nothing_was_sent(calls)

    def test_a_malformed_revision_is_refused(self):
        with self.assertRaisesRegex(ValueError, "full Git commit SHA"):
            pipeline.deploy(real_profile(), REPO_ROOT, "main")

    def test_a_deployment_host_that_is_not_a_gate_alias_is_refused(self):
        for host in ("15.204.111.61", "root@ci-biggestServer", "ci-x -oProxyCommand=id", "biggestServer", "ci-", "ci-a.b"):
            profile = real_profile()
            profile["deployment"]["host"] = host
            with self.subTest(host=host):
                error, calls = self.deploy(profile=profile)
                self.assertIsInstance(error, ValueError)
                self.assertIn("Invalid configured deployment host", str(error))
                self.assertEqual(calls["ssh"], [])

    def test_an_invalid_deployment_app_is_refused(self):
        profile = real_profile()
        profile["deployment"]["app"] = "bossclinician; reboot"
        error, calls = self.deploy(profile=profile)
        self.assertIsInstance(error, ValueError)
        self.assertEqual(calls["ssh"], [])

    def test_a_gate_that_has_not_verified_the_source_is_respected(self):
        error, calls = self.deploy(preflight={"deploy_enabled": False, "baseline_revision": BASELINE})
        self.assertIsInstance(error, ValueError)
        self.assertIn("reconciliation is still required", str(error))
        self.assert_nothing_was_sent(calls)

    def test_a_missing_baseline_is_refused(self):
        for baseline in (None, ""):
            with self.subTest(baseline=baseline):
                error, calls = self.deploy(preflight={"deploy_enabled": True, "baseline_revision": baseline})
                self.assertIsInstance(error, ValueError)
                self.assertIn("No verified baseline", str(error))
                self.assert_nothing_was_sent(calls)

    def test_a_baseline_that_is_not_an_ancestor_is_refused(self):
        error, calls = self.deploy(ancestor=False)
        self.assertIsInstance(error, subprocess.CalledProcessError)
        self.assert_nothing_was_sent(calls)

    def test_schema_and_deployment_changes_need_a_migration_aware_release(self):
        # The default answer of every gate: no offer of migration-aware releases.
        protected = (
            "backend/src/db/migrations/243_example.sql",
            "backend/src/db/schema.sql",
            "backend/src/db/repos.ts",
            "k8s/gateway.Dockerfile",
            "k8s/ingress-bossclinician-com.yaml",
            "deploy/values.yaml",
            "infra/main.tf",
            "backend/prisma/schema.prisma",
            "scripts/migrate-s3-account.sh",
        )
        for path in protected:
            with self.subTest(path=path):
                error, calls = self.deploy(changed=("README.md", path))
                self.assertIsInstance(error, ValueError)
                self.assertIn("migration-aware release is required", str(error))
                self.assert_nothing_was_sent(calls)

    def test_ordinary_changes_are_not_mistaken_for_protected_ones(self):
        # Matching is by whole path component, plus the scripts/migrate prefix.
        allowed = (
            "backend/src/routes/public/health.ts",
            "frontend/src/pages/Home.tsx",
            "ai/app/main.py",
            "nginx/site.conf",
            "scripts/deploy-k3s.sh",
            "scripts/ci/deploy-release.sh",
            "backend/scripts/migrate-media-to-s3.ts",
            "docs/deployment-notes.md",
            ".github/ci/central-profile.json",
            "frontend/src/content/dbt.ts",
        )
        error, calls = self.deploy(changed=allowed)
        self.assertIsNone(error)
        self.assertEqual(len(calls["save"]), 1)

    # --- migration-aware releases -------------------------------------------

    SCHEMA_PATHS = (
        "backend/src/db/migrations/243_group_practice_edition_approval.sql",
        "backend/src/db/schema.sql",
        "backend/src/db/repos.ts",
        "backend/prisma/schema.prisma",
        "scripts/migrate-s3-account.sh",
    )
    MANIFEST_PATHS = (
        "k8s/gateway.Dockerfile",
        "k8s/ingress-bossclinician-com.yaml",
        "deploy/values.yaml",
        "infra/main.tf",
    )

    @staticmethod
    def opted_in(**capability):
        offer = {"enabled": True, "command": "deploy-migrate", "mode": "app-on-boot"}
        offer.update(capability)
        return {"deploy_enabled": True, "baseline_revision": BASELINE, "migration_release": offer}

    def test_a_schema_change_uses_the_migration_aware_command_when_the_gate_offers_it(self):
        # The gate backs the database up before the rollout; the release applies its own migrations at boot.
        profile = real_profile()
        host = profile["deployment"]["host"]
        for path in self.SCHEMA_PATHS:
            with self.subTest(path=path):
                error, calls = self.deploy(profile=profile, changed=("README.md", path), preflight=self.opted_in())
                self.assertIsNone(error)
                self.assertEqual(calls["ssh"], [
                    ["ssh", "-F", SSH_CONFIG, host, "preflight", "bossclinician", REVISION],
                    ["ssh", "-F", SSH_CONFIG, host, "deploy-migrate", "bossclinician", REVISION],
                ])
                self.assertEqual(calls["save"], [["docker", "save", *[
                    f"central-ci/bossclinician-{name}:{REVISION}" for name in ("backend", "frontend", "ai", "gateway")
                ]]])

    def test_a_code_only_release_stays_a_plain_deploy_when_the_gate_offers_migrations(self):
        # No schema change, no backup: the opt-in must not turn every release into a migration release.
        error, calls = self.deploy(preflight=self.opted_in())
        self.assertIsNone(error)
        self.assertEqual([command[4] for command in calls["ssh"]], ["preflight", "deploy"])

    def test_a_schema_change_is_refused_unless_the_gate_offers_exactly_this(self):
        # Every repository shares this file. Only an explicit offer from the gate changes its behaviour.
        offers = (
            {"deploy_enabled": True, "baseline_revision": BASELINE},
            {"deploy_enabled": True, "baseline_revision": BASELINE, "migration_release": None},
            {"deploy_enabled": True, "baseline_revision": BASELINE, "migration_release": True},
            {"deploy_enabled": True, "baseline_revision": BASELINE, "migration_release": "deploy-migrate"},
            self.opted_in(enabled=False, reason="Unsupported migration mode"),
            self.opted_in(enabled="true"),
            self.opted_in(enabled=1),
            self.opted_in(command="deploy"),
            self.opted_in(command="deploy-migrate; reboot"),
            {"deploy_enabled": True, "baseline_revision": BASELINE, "migration_release": {"enabled": True}},
        )
        for offer in offers:
            with self.subTest(offer=offer.get("migration_release", "absent")):
                error, calls = self.deploy(changed=(self.SCHEMA_PATHS[0],), preflight=offer)
                self.assertIsInstance(error, ValueError)
                self.assertIn("migration-aware release is required", str(error))
                self.assert_nothing_was_sent(calls)

    def test_deployment_manifests_are_refused_even_when_the_gate_offers_migrations(self):
        # The gate changes images and nothing else; a manifest change would silently not be applied.
        for path in self.MANIFEST_PATHS:
            for extra in ((), (self.SCHEMA_PATHS[0],)):
                with self.subTest(path=path, with_schema=bool(extra)):
                    error, calls = self.deploy(changed=("README.md", path, *extra), preflight=self.opted_in())
                    self.assertIsInstance(error, ValueError)
                    self.assertIn("operator release is required", str(error))
                    self.assertIn(path, str(error))
                    self.assert_nothing_was_sent(calls)

    def test_the_gate_cannot_make_the_pipeline_run_another_command(self):
        # Whatever preflight answers, the command sent is one of two fixed words.
        for offer in (self.opted_in(), self.opted_in(command="status"), {"deploy_enabled": True, "baseline_revision": BASELINE}):
            for changed in (("README.md",), (self.SCHEMA_PATHS[0],)):
                try:
                    command = pipeline.release_command(changed, offer.get("migration_release"))
                except ValueError:
                    continue
                self.assertIn(command, ("deploy", "deploy-migrate"))

    def test_a_failed_migration_release_fails_the_job(self):
        error, calls = self.deploy(changed=(self.SCHEMA_PATHS[0],), preflight=self.opted_in(), gate_code=1)
        self.assertIsInstance(error, RuntimeError)
        self.assertIn("Image transfer or deployment failed", str(error))
        self.assertEqual(calls["ssh"][-1][4], "deploy-migrate")

    def test_a_failed_transfer_or_rollout_fails_the_job(self):
        for save_code, gate_code in ((1, 0), (0, 1)):
            with self.subTest(save=save_code, gate=gate_code):
                error, _ = self.deploy(save_code=save_code, gate_code=gate_code)
                self.assertIsInstance(error, RuntimeError)
                self.assertIn("Image transfer or deployment failed", str(error))


if __name__ == "__main__":
    unittest.main()
