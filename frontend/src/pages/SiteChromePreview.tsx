import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { Container } from "@/components/ui/Container";

/**
 * What "Website text" shows for the header menu and footer: the real header
 * and footer around a short stand-in page, so every word in them can be
 * clicked and changed. Not a public route. Layout is left out on purpose: it
 * would also load the cookie banner, analytics and the floating call.
 */
export default function SiteChromePreview() {
  return (
    <div className="flex min-h-[70vh] flex-col bg-night-deep">
      <Header />
      <Container className="flex-1 py-20 text-center">
        <p className="text-[0.62rem] font-bold uppercase tracking-[0.3em] text-gold/75">Any page</p>
        <p className="mx-auto mt-4 max-w-md text-sm leading-[1.8] text-white/60">
          Every page on the site sits between this header and this footer. The
          dropdown menus and the phone menu use the same words.
        </p>
      </Container>
      <Footer />
    </div>
  );
}
