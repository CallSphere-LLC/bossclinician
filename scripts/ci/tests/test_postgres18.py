"""Contract for the PostgreSQL 18 run of the backend's database suites.

The production database is moving from its own PostgreSQL 16 container, where
the application role is a superuser, to a shared PostgreSQL 18 server, where it
only owns its database. CI therefore runs every database suite a second time on
18 through a role with no superuser rights. These tests keep that run honest.
"""
from __future__ import annotations

import unittest

from test_workflows import WORKFLOWS, load, steps


class Postgres18ContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.job = load(WORKFLOWS / "ci.yml")["jobs"]["backend"]
        cls.step = next(s for s in steps(cls.job) if "PostgreSQL 18" in s.get("name", ""))

    def test_both_versions_have_a_service(self):
        services = self.job["services"]
        self.assertTrue(services["postgres"]["image"].startswith("postgres:16"))
        self.assertTrue(services["postgres18"]["image"].startswith("postgres:18"))
        self.assertIn("pg_isready", services["postgres18"]["options"])
        # Loopback only, on a port Docker picks: the runner is a shared server.
        self.assertEqual(services["postgres18"]["ports"], ["127.0.0.1::5432"])

    def test_the_run_targets_the_18_service(self):
        environment = self.step["env"]
        self.assertEqual(environment["PG18_CONTAINER"], "${{ job.services.postgres18.id }}")
        self.assertEqual(environment["PG18_PORT"], "${{ job.services.postgres18.ports['5432'] }}")
        self.assertIn("localhost:$PG18_PORT/postgres", self.step["run"])

    def test_the_suites_run_as_a_role_without_elevated_rights(self):
        command = self.step["run"]
        for attribute in ("NOSUPERUSER", "NOCREATEROLE", "NOREPLICATION", "NOBYPASSRLS"):
            self.assertIn(attribute, command)
        self.assertIn('TEST_DATABASE_URL="postgres://boss_owner:', command)
        self.assertNotIn("postgres://boss:", command)

    def test_it_runs_the_same_selection_as_the_16_run(self):
        sixteen = next(s for s in steps(self.job) if "integration" in s.get("name", "").lower())
        selection = "npx vitest run integration.test --maxWorkers=1"
        self.assertIn(selection, sixteen["run"])
        self.assertIn(selection, self.step["run"])
        self.assertEqual(self.step["env"]["WORKER_ENABLED"], "false")

    def test_it_blocks_the_build_like_any_other_step(self):
        self.assertNotIn("continue-on-error", self.step)
        self.assertNotIn("if", self.step)


if __name__ == "__main__":
    unittest.main()
