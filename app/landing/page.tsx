import Image from "next/image";
import Link from "next/link";
import { SCRAMBLE_THEME } from "@/lib/scramble-theme";
import { CONTACT, PublicFooter, PublicNav, PUBLIC_CHROME_STYLES } from "@/components/PublicSiteChrome";

/* ═══════════════════════════════════════════════════════════════
   SCRAMBLE — Homepage
   Web design first, then the marketing that follows. Call-led:
   every path ends at "Book a free call" (/contact).
   ═══════════════════════════════════════════════════════════════ */

const ONLY_VANS_URL = "https://www.onlyvanslimited.com";

export default function LandingPage() {
  return (
    <div className="sc-root home">
      <style>{SCRAMBLE_THEME}</style>
      <style>{PUBLIC_CHROME_STYLES}</style>
      <style>{homeStyles}</style>

      <PublicNav />

      {/* ─── Hero ─── */}
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-copy">
            <div className="eyebrow">Web design &amp; marketing for local businesses</div>
            <h1 className="hero-title">
              Beautiful websites that <span className="sc-gradient-gold">bring in local customers.</span>
            </h1>
            <p className="hero-sub">
              We design and build your website, get it found on Google, and keep the
              enquiries coming with SEO, ads and social. One small team, one plan, and a
              clear report every month.
            </p>
            <div className="hero-actions">
              <Link href="/contact" className="btn-primary">
                Book a free call <Arrow />
              </Link>
              <a href="#work" className="btn-secondary">See our work</a>
            </div>
            <div className="hero-contact">
              Or message us on <a href={CONTACT.whatsappHref} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            </div>
          </div>

          <div className="hero-visual" aria-label="The Only Vans website, designed and built by Scramble">
            <BrowserFrame>
              <Image
                src="/work/only-vans-desktop.png"
                alt="Only Vans homepage on a laptop"
                width={2160}
                height={1350}
                sizes="(max-width: 960px) 92vw, 600px"
                fetchPriority="high"
                loading="eager"
              />
            </BrowserFrame>
            <PhoneFrame className="hero-phone">
              <Image
                src="/work/only-vans-mobile.png"
                alt="Only Vans homepage on a phone"
                width={780}
                height={1688}
                sizes="170px"
                loading="eager"
              />
            </PhoneFrame>
            <div className="hero-caption">Only Vans, Wantage: designed and built by Scramble</div>
          </div>
        </div>
      </section>

      {/* ─── Services ─── */}
      <section id="services" className="section">
        <div className="section-head">
          <div className="eyebrow">What we do</div>
          <h2 className="section-title">Everything your business needs to be found online</h2>
          <p className="section-sub">
            Take the full package, or pick the single service you need. Either way you work
            with the same two people from the first call onwards.
          </p>
        </div>

        <div className="package">
          <div className="package-copy">
            <div className="package-tag">Most popular</div>
            <h3>The Scramble package</h3>
            <p>
              A new website and everything that makes it work. We build the site, research
              the searches your customers make, and keep improving your rankings month after
              month.
            </p>
            <Link href="/contact" className="btn-primary package-btn">
              Talk to us about the package <Arrow />
            </Link>
          </div>
          <ul className="package-list">
            {PACKAGE.map((item) => (
              <li key={item.title}>
                <Check />
                <div>
                  <strong>{item.title}</strong>
                  <span>{item.desc}</span>
                </div>
              </li>
            ))}
            <li className="package-addon">
              <Plus />
              <div>
                <strong>Add Google &amp; Meta ads</strong>
                <span>Paid campaigns run alongside your SEO for faster enquiries.</span>
              </div>
            </li>
          </ul>
        </div>

        <div className="services-label">Or choose a single service</div>
        <div className="service-grid">
          {SERVICES.map((s) => (
            <article className="service-card" key={s.title}>
              <div className="service-icon" aria-hidden>{s.icon}</div>
              <h3>{s.title}</h3>
              <p>{s.desc}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ─── Our work ─── */}
      <section id="work" className="section work">
        <div className="work-inner">
          <div className="work-visual">
            <BrowserFrame>
              <Image
                src="/work/only-vans-desktop.png"
                alt="The Only Vans website on desktop"
                width={2160}
                height={1350}
                sizes="(max-width: 960px) 92vw, 640px"
              />
            </BrowserFrame>
            <PhoneFrame className="work-phone">
              <Image
                src="/work/only-vans-mobile.png"
                alt="The Only Vans website on a phone"
                width={780}
                height={1688}
                sizes="160px"
              />
            </PhoneFrame>
          </div>
          <div className="work-copy">
            <div className="eyebrow">Our work</div>
            <h2 className="section-title">Only Vans</h2>
            <p className="work-meta">Van sales, servicing and repairs · Wantage, Oxfordshire</p>
            <p className="work-text">
              Only Vans needed a website that looked as good as the vans on their forecourt
              and worked just as well on a phone. We designed and built it from scratch,
              then kept going with the marketing around it.
            </p>
            <ul className="work-list">
              {WORK.map((w) => (
                <li key={w}><Check />{w}</li>
              ))}
            </ul>
            <a href={ONLY_VANS_URL} target="_blank" rel="noopener noreferrer" className="btn-secondary">
              Visit the live site <Arrow />
            </a>
          </div>
        </div>
      </section>

      {/* ─── How it works ─── */}
      <section id="how" className="section">
        <div className="section-head">
          <div className="eyebrow">How it works</div>
          <h2 className="section-title">From first call to monthly results</h2>
        </div>
        <ol className="steps">
          {STEPS.map((s, i) => (
            <li className="step" key={s.title}>
              <div className="step-num">{i + 1}</div>
              <h3>{s.title}</h3>
              <p>{s.desc}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ─── Client portal ─── */}
      <section className="section portal">
        <div className="portal-inner">
          <div className="portal-copy">
            <div className="eyebrow">Your client portal</div>
            <h2 className="section-title">Always know what we&apos;re doing for you</h2>
            <p className="section-sub left">
              Every client gets their own login. No chasing us for updates, no guessing
              where the money goes.
            </p>
            <ul className="portal-list">
              {PORTAL.map((p) => (
                <li key={p.title}>
                  <strong>{p.title}</strong>
                  <span>{p.desc}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="portal-mock" aria-hidden>
            <div className="mock-top">
              <span /><span /><span />
              <div className="mock-url">Your Scramble portal</div>
            </div>
            <div className="mock-body">
              <div className="mock-welcome">Welcome back</div>
              <div className="mock-tabs">
                <span className="on">Overview</span><span>Reports</span><span>Live data</span><span>Work in progress</span>
              </div>
              {["Wins this month", "What's next", "What we've worked on"].map((h, i) => (
                <div className="mock-block" key={h}>
                  <div className="mock-h">{h}</div>
                  <div className="mock-line" style={{ width: `${88 - i * 12}%` }} />
                  <div className="mock-line" style={{ width: `${64 + i * 8}%` }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ─── Who we are ─── */}
      <section id="team" className="section">
        <div className="section-head">
          <div className="eyebrow">Who we are</div>
          <h2 className="section-title">Two people, not a call centre</h2>
          <p className="section-sub">
            Scramble is Herbie and Gabriel. You speak to us on the first call, and we&apos;re
            the people doing the work after it.
          </p>
        </div>
        <div className="team">
          {TEAM.map((t) => (
            <div className="person" key={t.name}>
              {/* TODO: swap for real photos (public/team/herbie.jpg, public/team/gabriel.jpg) */}
              <div className="person-photo" role="img" aria-label={`Photo of ${t.name} coming soon`}>
                <span>{t.name[0]}</span>
              </div>
              <h3>{t.name}</h3>
              <div className="person-role">{t.role}</div>
              <p>{t.bio}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ─── CTA band ─── */}
      <section className="cta-band">
        <div className="cta-card">
          <h2>Let&apos;s talk about your business</h2>
          <p>
            A free, no-pressure call. Tell us where you are and where you want to be, and
            we&apos;ll tell you honestly what we&apos;d do.
          </p>
          <div className="cta-actions">
            <Link href="/contact" className="btn-white">Book a free call <Arrow /></Link>
            <a href={CONTACT.whatsappHref} target="_blank" rel="noopener noreferrer" className="btn-ghost-white">
              WhatsApp {CONTACT.whatsapp}
            </a>
          </div>
          <a href={`mailto:${CONTACT.email}`} className="cta-email">{CONTACT.email}</a>
        </div>
      </section>

      <PublicFooter />
    </div>
  );
}

/* ─── Pieces ─── */

function Arrow() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Check() {
  return (
    <span className="tick" aria-hidden>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
        <path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function Plus() {
  return (
    <span className="tick gold" aria-hidden>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
        <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </span>
  );
}

function BrowserFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="browser">
      <div className="browser-bar"><span /><span /><span /></div>
      <div className="browser-screen">{children}</div>
    </div>
  );
}

function PhoneFrame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`phone ${className ?? ""}`}>
      <div className="phone-screen">{children}</div>
    </div>
  );
}

const icon = (d: string) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <path d={d} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/* ─── Content ─── */

const PACKAGE = [
  { title: "Website design & build", desc: "A fast, mobile-first site designed around your business." },
  { title: "Keyword research", desc: "We find the searches your customers actually type." },
  { title: "Ongoing SEO", desc: "Monthly work to climb Google and stay there." },
  { title: "Monthly report & client portal", desc: "Plain-English results and a log of everything we've done." },
];

const SERVICES = [
  {
    title: "Website design & build",
    desc: "Custom-designed websites that look premium, load fast and turn visitors into enquiries.",
    icon: icon("M3 5h18v12H3zM8 21h8M12 17v4"),
  },
  {
    title: "SEO",
    desc: "Technical fixes, on-page content and links that move you up Google for the searches that matter.",
    icon: icon("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5"),
  },
  {
    title: "Google & Meta ads",
    desc: "Search, Facebook and Instagram campaigns set up, managed and tuned for enquiries, not clicks.",
    icon: icon("M4 19V9M10 19V5M16 19v-7M22 19H2"),
  },
  {
    title: "Content days & social media",
    desc: "We come to you, film and photograph your business, and turn it into posts for TikTok, YouTube, Instagram and Facebook.",
    icon: icon("M4 7h3l2-3h6l2 3h3v12H4zM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"),
  },
  {
    title: "Listings & local SEO",
    desc: "Your Google Business Profile and directory listings set up and kept consistent, so you show up on the map.",
    icon: icon("M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"),
  },
];

const WORK = [
  "Website designed and built from scratch",
  "Built for phones first, where most customers find them",
  "Google Business Profile and directory listings set up",
  "Content days filmed on site",
  "TikTok and YouTube channels launched",
];

const STEPS = [
  { title: "A free call", desc: "We learn about your business, your customers and what you want more of." },
  { title: "Your plan", desc: "We come back with a clear plan and price. No lock-in surprises." },
  { title: "Build & optimise", desc: "We design, build and launch, then keep improving every month." },
  { title: "Monthly report", desc: "A plain-English report on what we did and what changed, in your portal." },
];

const PORTAL = [
  { title: "Monthly reports", desc: "Wins, what's next and what we worked on, with charts you can download as a PDF." },
  { title: "Live data", desc: "Your Google search and website numbers, straight from the source." },
  { title: "Work in progress", desc: "A simple running list of every job we complete for you." },
];

const TEAM = [
  {
    name: "Herbie",
    role: "Systems expert",
    bio: "Builds your website and the systems behind it. Herbie is driven by making every month work harder than the last, so more of our time turns into results for you.",
  },
  {
    name: "Gabriel",
    role: "Digital marketing expert",
    bio: "The strategy behind every campaign. Gabriel brings years of digital marketing experience to deciding where your budget goes and how your business gets found.",
  },
];

/* ─── Styles ─── */

const homeStyles = `
  .home { overflow-x: hidden; }
  :where(.home) :where(h1, h2, h3, p, ul, ol) { margin: 0; }
  .eyebrow {
    display: inline-block; font-size: 13px; font-weight: 700; letter-spacing: 1.5px;
    text-transform: uppercase; color: #2d7fe0; margin-bottom: 14px;
  }

  /* Buttons */
  .btn-primary, .btn-secondary, .btn-white, .btn-ghost-white {
    display: inline-flex; align-items: center; justify-content: center; gap: 10px;
    font-size: 16px; font-weight: 700; text-decoration: none;
    padding: 15px 26px; border-radius: 13px; transition: all 0.25s cubic-bezier(0.4,0,0.2,1);
  }
  .btn-primary {
    color: white; background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%);
    box-shadow: 0 12px 28px rgba(74, 158, 255, 0.4), inset 0 1px 0 rgba(255,255,255,0.3);
  }
  .btn-primary:hover { transform: translateY(-2px); box-shadow: 0 16px 36px rgba(74, 158, 255, 0.5); }
  .btn-secondary {
    color: #2d7fe0; background: white; border: 1px solid rgba(122, 178, 255, 0.35);
    box-shadow: 0 6px 18px rgba(74, 158, 255, 0.1);
  }
  .btn-secondary:hover { transform: translateY(-2px); box-shadow: 0 10px 26px rgba(74, 158, 255, 0.2); }
  .btn-white { color: #1f6cc8; background: white; box-shadow: 0 12px 30px rgba(0,0,0,0.15); }
  .btn-white:hover { transform: translateY(-2px); }
  .btn-ghost-white { color: white; border: 1px solid rgba(255,255,255,0.5); }
  .btn-ghost-white:hover { background: rgba(255,255,255,0.12); }

  /* Hero */
  .hero { padding: 140px 28px 90px; }
  .hero-inner {
    max-width: 1180px; margin: 0 auto;
    display: grid; grid-template-columns: 1fr 1.08fr; gap: 56px; align-items: center;
  }
  .hero-title { font-size: 58px; font-weight: 800; line-height: 1.06; letter-spacing: -2px; color: #16243a; margin-bottom: 22px; }
  .hero-sub { font-size: 19px; line-height: 1.65; color: #4f6079; max-width: 540px; margin-bottom: 32px; }
  .hero-actions { display: flex; gap: 14px; flex-wrap: wrap; margin-bottom: 18px; }
  .hero-contact { font-size: 15px; color: #5a6b82; }
  .hero-contact a { color: #2d7fe0; font-weight: 700; text-decoration: none; }
  .hero-contact a:hover { text-decoration: underline; }

  .hero-visual { position: relative; padding: 0 0 56px 0; }
  .hero-phone { position: absolute; width: 170px; right: -14px; bottom: 0; }
  .hero-caption {
    position: absolute; left: 0; bottom: 6px; font-size: 13px; font-weight: 600; color: #5a6b82;
    background: rgba(255,255,255,0.85); border: 1px solid rgba(122,178,255,0.25);
    padding: 7px 12px; border-radius: 999px;
  }

  /* Device frames */
  .browser {
    border-radius: 14px; overflow: hidden; background: white;
    border: 1px solid rgba(122, 178, 255, 0.25);
    box-shadow: 0 40px 90px rgba(45, 127, 224, 0.22), 0 12px 30px rgba(45, 127, 224, 0.12);
  }
  .browser-bar { display: flex; gap: 7px; padding: 11px 14px; background: #eef4fc; border-bottom: 1px solid rgba(122,178,255,0.2); }
  .browser-bar span { width: 10px; height: 10px; border-radius: 50%; background: #c8d6ea; }
  .browser-screen img { display: block; width: 100%; height: auto; }
  .phone {
    padding: 8px; border-radius: 30px; background: #16243a;
    box-shadow: 0 30px 60px rgba(22, 36, 58, 0.35), inset 0 0 0 2px #2c3d57;
  }
  .phone-screen { border-radius: 23px; overflow: hidden; background: white; }
  .phone-screen img { display: block; width: 100%; height: auto; }

  /* Sections */
  .section { padding: 90px 28px; scroll-margin-top: 40px; }
  .section-head { text-align: center; max-width: 680px; margin: 0 auto 52px; }
  .section-title { font-size: 42px; font-weight: 800; line-height: 1.14; letter-spacing: -1.2px; color: #16243a; margin-bottom: 16px; }
  .section-sub { font-size: 18px; color: #4f6079; line-height: 1.65; }
  .section-sub.left { margin-bottom: 28px; }

  /* Package */
  .package {
    max-width: 1120px; margin: 0 auto;
    display: grid; grid-template-columns: 1fr 1fr; gap: 44px; align-items: center;
    padding: 48px; border-radius: 28px; color: white;
    background: linear-gradient(135deg, #2d7fe0 0%, #1a4f96 100%);
    box-shadow: 0 30px 70px rgba(45, 127, 224, 0.3), inset 0 1px 0 rgba(255,255,255,0.2);
    position: relative; overflow: hidden;
  }
  .package::before {
    content: ''; position: absolute; top: -40%; right: -15%; width: 460px; height: 460px; border-radius: 50%;
    background: radial-gradient(circle, rgba(244,185,66,0.3), transparent 70%); pointer-events: none;
  }
  .package-copy, .package-list { position: relative; }
  .package-tag {
    display: inline-block; font-size: 12px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase;
    background: #f4b942; color: #3d2a00; padding: 6px 12px; border-radius: 999px; margin-bottom: 16px;
  }
  .package h3 { font-size: 34px; font-weight: 800; letter-spacing: -0.8px; margin-bottom: 14px; }
  .package-copy p { font-size: 17px; line-height: 1.65; color: rgba(255,255,255,0.88); margin-bottom: 26px; }
  .package-btn { background: white; color: #1f6cc8; box-shadow: 0 12px 30px rgba(0,0,0,0.18); }
  .package-btn:hover { box-shadow: 0 16px 36px rgba(0,0,0,0.24); }
  .package-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .package-list li {
    display: flex; gap: 14px; align-items: flex-start; padding: 16px 18px; border-radius: 16px;
    background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.16);
  }
  .package-list strong { display: block; font-size: 16px; margin-bottom: 3px; }
  .package-list span { font-size: 14px; line-height: 1.5; color: rgba(255,255,255,0.8); }
  .package-list .package-addon { border-style: dashed; border-color: rgba(244,185,66,0.6); }
  .tick {
    flex-shrink: 0; width: 22px; height: 22px; border-radius: 7px; margin-top: 1px;
    display: inline-flex; align-items: center; justify-content: center;
    background: linear-gradient(135deg, #7cb9ff, #4a9eff); color: white;
  }
  .package .tick { background: white; color: #2d7fe0; }
  .tick.gold, .package .tick.gold { background: #f4b942; color: #3d2a00; }

  .services-label {
    max-width: 1120px; margin: 56px auto 20px; font-size: 14px; font-weight: 700;
    letter-spacing: 1.2px; text-transform: uppercase; color: #5a6b82; text-align: center;
  }
  .service-grid {
    max-width: 1120px; margin: 0 auto;
    display: grid; grid-template-columns: repeat(6, 1fr); gap: 20px;
  }
  .service-card {
    grid-column: span 2;
    background: white; border: 1px solid rgba(122, 178, 255, 0.18); border-radius: 20px; padding: 28px 26px;
    box-shadow: 0 10px 30px rgba(45, 127, 224, 0.06);
    transition: transform 0.3s, box-shadow 0.3s;
  }
  .service-card:nth-child(4) { grid-column: 2 / span 2; }
  .service-card:hover { transform: translateY(-4px); box-shadow: 0 18px 44px rgba(45, 127, 224, 0.13); }
  .service-icon {
    width: 48px; height: 48px; border-radius: 14px; margin-bottom: 18px;
    display: flex; align-items: center; justify-content: center;
    background: #eaf3ff; color: #2d7fe0;
  }
  .service-card h3 { font-size: 19px; font-weight: 700; color: #16243a; margin-bottom: 8px; }
  .service-card p { font-size: 15px; line-height: 1.6; color: #4f6079; }

  /* Work */
  .work { background: white; }
  .work-inner {
    max-width: 1140px; margin: 0 auto;
    display: grid; grid-template-columns: 1.15fr 1fr; gap: 64px; align-items: center;
  }
  .work-visual { position: relative; padding-bottom: 40px; }
  .work-phone { position: absolute; width: 160px; left: -18px; bottom: 0; }
  .work-meta { font-size: 15px; font-weight: 600; color: #2d7fe0; margin-bottom: 18px; }
  .work-text { font-size: 17px; line-height: 1.7; color: #4f6079; margin-bottom: 22px; }
  .work-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 12px; margin-bottom: 30px; }
  .work-list li { display: flex; gap: 12px; align-items: flex-start; font-size: 16px; color: #2c3d57; line-height: 1.5; }

  /* Steps */
  .steps {
    list-style: none; padding: 0; max-width: 1120px; margin: 0 auto;
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px; counter-reset: none;
  }
  .step {
    background: white; border: 1px solid rgba(122, 178, 255, 0.18); border-radius: 20px; padding: 28px 24px;
    box-shadow: 0 10px 30px rgba(45, 127, 224, 0.06);
  }
  .step-num {
    width: 44px; height: 44px; border-radius: 13px; margin-bottom: 18px;
    display: flex; align-items: center; justify-content: center;
    font-size: 19px; font-weight: 800; color: white;
    background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%);
    box-shadow: 0 8px 20px rgba(74, 158, 255, 0.35);
  }
  .step h3 { font-size: 19px; font-weight: 700; color: #16243a; margin-bottom: 8px; }
  .step p { font-size: 15px; line-height: 1.6; color: #4f6079; }

  /* Portal */
  .portal { background: linear-gradient(180deg, #eaf3ff 0%, #f4f9ff 100%); }
  .portal-inner {
    max-width: 1120px; margin: 0 auto;
    display: grid; grid-template-columns: 1fr 1fr; gap: 56px; align-items: center;
  }
  .portal-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 16px; }
  .portal-list li { padding-left: 18px; border-left: 3px solid #4a9eff; }
  .portal-list strong { display: block; font-size: 17px; color: #16243a; margin-bottom: 4px; }
  .portal-list span { font-size: 15px; line-height: 1.55; color: #4f6079; }
  .portal-mock {
    background: white; border-radius: 18px; overflow: hidden;
    border: 1px solid rgba(122, 178, 255, 0.25);
    box-shadow: 0 40px 90px rgba(45, 127, 224, 0.2);
    transform: perspective(1400px) rotateY(-6deg) rotateX(3deg);
  }
  .mock-top { display: flex; align-items: center; gap: 7px; padding: 12px 16px; background: #eef4fc; }
  .mock-top > span { width: 10px; height: 10px; border-radius: 50%; background: #c8d6ea; }
  .mock-url { margin-left: 12px; font-size: 12px; font-weight: 600; color: #5a6b82; }
  .mock-body { padding: 24px; }
  .mock-welcome { font-size: 22px; font-weight: 800; color: #16243a; margin-bottom: 14px; }
  .mock-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 18px; }
  .mock-tabs span { font-size: 12px; font-weight: 700; color: #5a6b82; padding: 6px 10px; border-radius: 8px; background: #f2f6fc; }
  .mock-tabs span.on { background: #2d7fe0; color: white; }
  .mock-block { padding: 14px 16px; border-radius: 12px; border: 1px solid #e3eaf4; margin-bottom: 10px; }
  .mock-h { font-size: 13px; font-weight: 700; color: #16243a; margin-bottom: 10px; }
  .mock-line { height: 8px; border-radius: 4px; background: #e6eef9; margin-bottom: 7px; }

  /* Team */
  .team { max-width: 820px; margin: 0 auto; display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
  .person {
    text-align: center; background: white; border: 1px solid rgba(122, 178, 255, 0.18);
    border-radius: 24px; padding: 32px 28px; box-shadow: 0 10px 30px rgba(45, 127, 224, 0.06);
  }
  .person-photo {
    width: 140px; height: 140px; border-radius: 50%; margin: 0 auto 20px;
    display: flex; align-items: center; justify-content: center;
    background: linear-gradient(135deg, #eaf3ff, #cfe4ff); border: 2px dashed #9cc4f5;
  }
  .person-photo span { font-size: 48px; font-weight: 800; color: #2d7fe0; }
  .person h3 { font-size: 22px; font-weight: 800; color: #16243a; }
  .person-role { font-size: 14px; font-weight: 700; color: #2d7fe0; margin: 4px 0 12px; }
  .person p { font-size: 15px; line-height: 1.6; color: #4f6079; }

  /* CTA */
  .cta-band { padding: 40px 28px 100px; }
  .cta-card {
    max-width: 880px; margin: 0 auto; text-align: center; color: white;
    padding: 60px 48px; border-radius: 28px;
    background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%);
    box-shadow: 0 30px 70px rgba(45, 127, 224, 0.35);
  }
  .cta-card h2 { font-size: 40px; font-weight: 800; letter-spacing: -1px; margin-bottom: 14px; }
  .cta-card p { font-size: 18px; line-height: 1.6; color: rgba(255,255,255,0.92); max-width: 560px; margin: 0 auto 30px; }
  .cta-actions { display: flex; gap: 14px; justify-content: center; flex-wrap: wrap; margin-bottom: 20px; }
  .cta-email { color: white; font-weight: 600; font-size: 15px; opacity: 0.9; overflow-wrap: anywhere; }

  /* Responsive */
  @media (max-width: 960px) {
    .hero { padding: 120px 20px 70px; }
    .hero-inner, .work-inner, .portal-inner, .package { grid-template-columns: 1fr; gap: 40px; }
    .hero-title { font-size: 42px; letter-spacing: -1.2px; }
    .hero-visual { max-width: 600px; margin: 0 auto; width: 100%; }
    .hero-phone { width: 120px; right: 0; }
    .work-visual { order: -1; max-width: 640px; margin: 0 auto; width: 100%; }
    .work-phone { width: 120px; left: 0; }
    .section { padding: 70px 20px; }
    .section-title { font-size: 32px; }
    .package { padding: 36px 26px; }
    .package h3 { font-size: 28px; }
    .service-grid { grid-template-columns: 1fr 1fr; }
    .service-card, .service-card:nth-child(4) { grid-column: auto; }
    .steps { grid-template-columns: 1fr 1fr; }
    .portal-mock { transform: none; }
    .cta-card { padding: 44px 24px; }
    .cta-card h2 { font-size: 30px; }
  }
  @media (max-width: 600px) {
    .hero { padding: 110px 16px 60px; }
    .section { padding: 60px 16px; }
    .cta-band { padding: 20px 16px 70px; }
    .hero-title { font-size: 36px; }
    .hero-sub { font-size: 17px; }
    .hero-actions a { flex: 1 1 100%; }
    .hero-phone { width: 96px; border-radius: 20px; padding: 5px; }
    .hero-phone .phone-screen { border-radius: 15px; }
    .hero-caption { font-size: 12px; }
    .work-phone { width: 96px; border-radius: 20px; padding: 5px; }
    .work-phone .phone-screen { border-radius: 15px; }
    .service-grid, .steps, .team { grid-template-columns: 1fr; }
    .package { padding: 28px 20px; border-radius: 22px; }
  }
`;
