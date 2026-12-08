import Link from "next/link";
import MobileMenu from "@/components/site/MobileMenu";

// Nav + footer for public marketing pages built on SCRAMBLE_THEME (sc-* classes).
// Render <style>{PUBLIC_CHROME_STYLES}</style> alongside SCRAMBLE_THEME.

export const CONTACT = {
  whatsapp: "+44 7304 025648",
  whatsappHref: "https://wa.me/447304025648",
  email: "partnerships@scramblemarketing.co.uk",
};

export function PublicNav({ tone = "light" }: { tone?: "light" | "dark" }) {
  return (
    <nav className={`sc-nav${tone === "dark" ? " pub-dark" : ""}`}>
      <div className="sc-nav-inner">
        <Link href="/landing" className="sc-logo">
          <div className="sc-logo-mark">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path d="M13 2L4.5 12.5H11L9 22L18.5 10.5H12L13 2Z" fill="white" />
            </svg>
          </div>
          <span className="sc-logo-text">Scramble</span>
        </Link>
        <div className="pub-nav-links">
          <Link href="/landing#services" className="pub-hide-sm">Services</Link>
          <Link href="/landing#work" className="pub-hide-sm">Our work</Link>
          <Link href="/landing#how" className="pub-hide-sm">How it works</Link>
          <Link href="/info" className="pub-hide-sm">About</Link>
          <Link href="/auth/signin" className="pub-signin">Client login</Link>
          <Link href="/contact" className="pub-nav-cta">Book a free call</Link>
          <MobileMenu />
        </div>
      </div>
    </nav>
  );
}

export function PublicFooter() {
  return (
    <footer className="pub-footer">
      <div className="pub-footer-inner">
        <div className="pub-footer-cols">
          <div className="pub-footer-brand">
            <div className="pub-footer-name">Scramble Marketing</div>
            <p>Websites, SEO, ads and social for local businesses.</p>
          </div>
          <div className="pub-footer-col">
            <div className="pub-footer-head">Get in touch</div>
            <a href={CONTACT.whatsappHref} target="_blank" rel="noopener noreferrer">WhatsApp {CONTACT.whatsapp}</a>
            <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>
            <Link href="/contact">Book a free call</Link>
          </div>
          <div className="pub-footer-col">
            <div className="pub-footer-head">Explore</div>
            <Link href="/landing#services">Services</Link>
            <Link href="/landing#work">Our work</Link>
            <Link href="/info">About</Link>
            <Link href="/auth/signin">Client login</Link>
          </div>
        </div>
        <div className="pub-footer-bottom">
          <div className="pub-footer-links">
            <Link href="/privacy-policy">Privacy Policy</Link>
            <span className="dot">·</span>
            <Link href="/cookie-policy">Cookie Policy</Link>
            <span className="dot">·</span>
            <Link href="/terms">Terms of Service</Link>
            <span className="dot">·</span>
            <Link href="/data-deletion">Data Deletion</Link>
          </div>
          <p>© {new Date().getFullYear()} Scramble Group Ltd.</p>
        </div>
      </div>
    </footer>
  );
}

export const PUBLIC_CHROME_STYLES = `
  .pub-nav-links { display: flex; align-items: center; gap: 26px; }
  .pub-nav-links a {
    color: #4a5a72; font-size: 15px; font-weight: 600; text-decoration: none;
    transition: color 0.2s;
  }
  .pub-nav-links a:hover { color: #2d7fe0; }
  .pub-nav-links a.pub-nav-cta {
    color: white; padding: 10px 18px; border-radius: 11px;
    background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%);
    box-shadow: 0 8px 20px rgba(74, 158, 255, 0.35), inset 0 1px 0 rgba(255,255,255,0.3);
    transition: transform 0.2s, box-shadow 0.2s;
  }
  .pub-nav-links a.pub-nav-cta:hover { color: white; transform: translateY(-1px); box-shadow: 0 12px 26px rgba(74, 158, 255, 0.45); }

  .sc-nav.pub-dark { background: rgba(6, 13, 24, 0.62); border-bottom-color: rgba(255,255,255,0.07); }
  .sc-nav.pub-dark .sc-logo-text { background: none; -webkit-text-fill-color: white; color: white; }
  .sc-nav.pub-dark .pub-nav-links a { color: #c3d1e6; }
  .sc-nav.pub-dark .pub-nav-links a:hover { color: white; }
  .sc-nav.pub-dark .pub-nav-links a.pub-nav-cta { color: white; }

  .pub-footer { padding: 56px 28px 36px; background: #16243a; color: #c9d6ea; }
  .pub-footer-inner { max-width: 1120px; margin: 0 auto; }
  .pub-footer-cols { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 32px; padding-bottom: 36px; border-bottom: 1px solid rgba(255,255,255,0.1); }
  .pub-footer-name { font-size: 20px; font-weight: 800; color: white; margin-bottom: 8px; }
  .pub-footer-brand p { font-size: 15px; line-height: 1.6; color: #9fb0c8; max-width: 300px; }
  .pub-footer-col { display: flex; flex-direction: column; gap: 10px; }
  .pub-footer-head { font-size: 13px; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; color: #7cb9ff; margin-bottom: 4px; }
  .pub-footer-col a { color: #dbe6f5; font-size: 15px; text-decoration: none; overflow-wrap: anywhere; }
  .pub-footer-col a:hover { color: white; text-decoration: underline; }
  .pub-footer-bottom { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; padding-top: 24px; }
  .pub-footer-bottom p { font-size: 14px; color: #8a9bb4; }
  .pub-footer-links { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .pub-footer-links a { color: #9fb0c8; font-size: 14px; font-weight: 600; text-decoration: none; }
  .pub-footer-links a:hover { color: white; }
  .pub-footer-links .dot { color: #4a5a72; }

  /* Mobile menu (button + drop-down panel), small screens only */
  .pub-menu { display: none; }
  .pub-menu-btn {
    display: flex; align-items: center; justify-content: center; width: 42px; height: 42px;
    border-radius: 11px; border: 1px solid rgba(122, 178, 255, 0.3); background: rgba(255,255,255,0.7);
    color: #16243a; cursor: pointer;
  }
  .pub-menu-panel {
    position: absolute; top: calc(100% + 8px); left: 16px; right: 16px;
    display: flex; flex-direction: column; padding: 10px; border-radius: 18px;
    background: #ffffff; border: 1px solid rgba(122, 178, 255, 0.2);
    box-shadow: 0 24px 60px rgba(22, 36, 58, 0.22);
    animation: pubMenuIn .22s ease-out;
  }
  .pub-menu-panel[hidden] { display: none; }
  @keyframes pubMenuIn { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
  .pub-nav-links .pub-menu-panel a {
    display: flex; align-items: center; gap: 10px; padding: 14px 14px; border-radius: 12px;
    font-size: 16px; font-weight: 600; color: #16243a;
  }
  .pub-nav-links .pub-menu-panel a:hover { background: rgba(74,158,255,0.08); color: #2d7fe0; }
  .pub-nav-links .pub-menu-panel a.pub-menu-login {
    margin-top: 6px; border-top: 1px solid rgba(122, 178, 255, 0.18); border-radius: 0 0 12px 12px; color: #2d7fe0; font-weight: 700;
  }
  .pub-nav-links .pub-menu-panel a.pub-menu-cta {
    justify-content: center; margin-top: 6px; color: white; font-weight: 700;
    background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%);
    box-shadow: 0 8px 20px rgba(74, 158, 255, 0.3);
  }
  .sc-nav.pub-dark .pub-menu-btn { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.16); color: white; }
  .sc-nav.pub-dark .pub-menu-panel { background: #0b1628; border-color: rgba(255,255,255,0.1); box-shadow: 0 24px 60px rgba(0,0,0,0.5); }
  .sc-nav.pub-dark .pub-nav-links .pub-menu-panel a { color: #dbe6f5; }
  .sc-nav.pub-dark .pub-nav-links .pub-menu-panel a:hover { background: rgba(255,255,255,0.06); color: white; }
  .sc-nav.pub-dark .pub-nav-links .pub-menu-panel a.pub-menu-login { color: #7cb9ff; border-top-color: rgba(255,255,255,0.1); }
  .sc-nav.pub-dark .pub-nav-links .pub-menu-panel a.pub-menu-cta { color: white; }

  @media (max-width: 960px) {
    .pub-nav-links .pub-hide-sm, .pub-nav-links > a.pub-signin { display: none; }
    .pub-menu { display: block; }
  }
  @media (max-width: 720px) {
    .pub-footer-cols { grid-template-columns: 1fr; gap: 26px; }
  }
  @media (max-width: 480px) {
    .sc-nav-inner { padding: 0 16px; }
    .pub-nav-links { gap: 12px; }
    .pub-nav-links a { font-size: 14px; }
    .pub-nav-links a.pub-nav-cta { padding: 9px 14px; }
  }
`;
