import { Fragment, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { SCRAMBLE_THEME } from "@/lib/scramble-theme";
import { CONTACT, PublicFooter, PublicNav, PUBLIC_CHROME_STYLES } from "@/components/PublicSiteChrome";
import MotionRoot from "@/components/site/MotionRoot";
import AuthLinkForwarder from "@/components/AuthLinkForwarder";

/* ═══════════════════════════════════════════════════════════════
   SCRAMBLE — Homepage
   Dark, moving, built around real work. Scramble blue + gold,
   Plus Jakarta Sans. Motion is CSS driven by a few variables that
   MotionRoot sets (see components/site/MotionRoot.tsx).
   Every path ends at "Book a free call" (/contact).
   ═══════════════════════════════════════════════════════════════ */

const ONLY_VANS_URL = "https://www.onlyvanslimited.com";
const SHOT_DESKTOP = { src: "/work/only-vans-full-desktop.jpg", width: 1440, height: 6016 };
const HERO_SHOT = { src: "/work/hero-laptop.jpg", width: 2400, height: 1357 };
const SHOT_MOBILE = { src: "/work/only-vans-full-mobile.jpg", width: 780, height: 19988 };

type Vars = CSSProperties & Record<`--${string}`, string | number>;

export default function LandingPage() {
  return (
    <div className="sc-root home">
      <AuthLinkForwarder />
      <style>{SCRAMBLE_THEME}</style>
      <style>{PUBLIC_CHROME_STYLES}</style>
      <style>{homeStyles}</style>
      <MotionRoot />

      <PublicNav tone="dark" />

      {/* ─── Hero ─── */}
      <section className="hero" data-progress="exit">
        <div className="hero-media" aria-hidden>
          <Image
            src={HERO_SHOT.src}
            alt=""
            fill
            sizes="100vw"
            loading="eager"
            fetchPriority="high"
            className="hero-img"
          />
        </div>
        <div className="hero-shade" aria-hidden />

        <div className="hero-copy">
          <div className="hero-text">
            <div className="pill rise" style={{ "--d": "0s" } as Vars}>
              <span className="pill-dot" />Web design &amp; marketing for local businesses
            </div>
            <h1 className="hero-title">
              <span className="l1"><Words text="Websites that look the part" start={1} /></span>
              <span className="l2 gold-line"><Words text="and win the work." start={6} /></span>
            </h1>
            <p className="hero-sub rise" style={{ "--d": "0.85s" } as Vars}>
              We design and build your website, get it found on Google, and keep the
              enquiries coming with SEO, ads and social. One small team, one plan, and a
              clear report every month.
            </p>
            <div className="hero-actions rise" style={{ "--d": "1s" } as Vars}>
              <Link href="/contact" className="btn-primary">Book a free call <Arrow /></Link>
              <a href="#work" className="btn-glass">See our work</a>
            </div>
          </div>
          <a href="#work" className="hero-caption rise" style={{ "--d": "1.3s" } as Vars}>
            <span className="cap-dot" />On screen: onlyvanslimited.com, designed &amp; built by Scramble
          </a>
        </div>
      </section>

      {/* ─── Marquee ─── */}
      <section className="marquee" aria-hidden>
        <div className="mq-row">
          <div className="mq-track">
            {[...MARQUEE, ...MARQUEE].map((t, i) => <span key={i}>{t}<i>✦</i></span>)}
          </div>
        </div>
        <div className="mq-row rev">
          <div className="mq-track">
            {[...MARQUEE_2, ...MARQUEE_2].map((t, i) => <span key={i}>{t}<i>✦</i></span>)}
          </div>
        </div>
      </section>

      {/* ─── Statement (lights up as you scroll) ─── */}
      <section className="statement" data-progress="words">
        <p className="statement-text">
          <ScrollWords text="Most local businesses already have a website. Very few have one that *wins* *them* *customers.* We design it, build it, then do the work that gets it *found.*" />
        </p>
      </section>

      {/* ─── Services ─── */}
      <section id="services" className="sec">
        <div className="sec-head" data-reveal>
          <div className="eyebrow">What we do</div>
          <h2 className="sec-title">Everything your business needs to be found online</h2>
          <p className="sec-sub">
            Take the full package, or pick the one service you need. Either way you work
            with the same two people from the first call onwards.
          </p>
        </div>

        <div className="package" data-reveal data-spot>
          <div className="package-copy">
            <div className="package-tag">Most popular</div>
            <h3>The Scramble package</h3>
            <p>
              A new website and everything that makes it work. We build the site, research
              the searches your customers make, and keep improving your rankings month after
              month.
            </p>
            <Link href="/contact" className="btn-white">Talk to us about the package <Arrow /></Link>
          </div>
          <ul className="package-list">
            {PACKAGE.map((item, i) => (
              <li key={item.title} data-reveal style={{ "--d": `${0.15 + i * 0.08}s` } as Vars}>
                <Check />
                <div><strong>{item.title}</strong><span>{item.desc}</span></div>
              </li>
            ))}
            <li className="addon" data-reveal style={{ "--d": "0.5s" } as Vars}>
              <Plus />
              <div><strong>Add Google &amp; Meta ads</strong><span>Paid campaigns alongside your SEO for faster enquiries.</span></div>
            </li>
          </ul>
        </div>

        <div className="svc-label" data-reveal>Or choose a single service</div>
        <div className="bento">
          {SERVICES.map((s, i) => (
            <article
              key={s.title}
              className={`svc${i === 0 ? " svc-wide" : ""}`}
              data-reveal
              data-spot
              style={{ "--d": `${i * 0.07}s` } as Vars}
            >
              <div className="svc-top">
                <span className="svc-icon" aria-hidden>{s.icon}</span>
                <span className="svc-num">0{i + 1}</span>
              </div>
              <h3>{s.title}</h3>
              <p>{s.desc}</p>
              {i === 0 && (
                <div className="svc-peek" aria-hidden>
                  <Image src="/work/only-vans-desktop.png" alt="" width={2160} height={1350} sizes="(max-width: 900px) 90vw, 560px" />
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      {/* ─── Showcase: the real site scrolls as you scroll ─── */}
      <section id="work" className="show" data-progress="sticky">
        <div className="show-sticky">
          <div className="show-copy">
            <div className="eyebrow">Our work</div>
            <h2 className="sec-title left">Only Vans</h2>
            <p className="show-meta">Van sales, servicing and repairs · Wantage, Oxfordshire</p>
            <p className="show-text">
              A website that looks as good as the vans on the forecourt and works just as
              well on a phone. Designed and built from scratch, then marketed every month.
            </p>
            <ol className="show-points">
              {WORK.map((w, i) => (
                <li key={w} style={{ "--i": i } as Vars}><span className="pt-num">0{i + 1}</span>{w}</li>
              ))}
            </ol>
            <a href={ONLY_VANS_URL} target="_blank" rel="noopener noreferrer" className="btn-glass">
              Visit the live site <Arrow />
            </a>
          </div>
          <div className="show-devices">
            <div className="show-glow" aria-hidden />
            <Laptop shot={SHOT_DESKTOP} mode="progress" alt="The full Only Vans website on a laptop" />
            <Phone shot={SHOT_MOBILE} mode="progress" alt="The full Only Vans website on a phone" className="show-phone" />
          </div>
          <div className="show-bar" aria-hidden><span /></div>
        </div>
      </section>

      {/* ─── How it works ─── */}
      <section id="how" className="sec how" data-progress="words">
        <div className="sec-head" data-reveal>
          <div className="eyebrow">How it works</div>
          <h2 className="sec-title">From first call to monthly results</h2>
        </div>
        <div className="track" aria-hidden><span /></div>
        <ol className="steps">
          {STEPS.map((s, i) => (
            <li className="step" key={s.title} style={{ "--i": i } as Vars}>
              <div className="step-num">{i + 1}</div>
              <h3>{s.title}</h3>
              <p>{s.desc}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ─── Client portal (light section for contrast) ─── */}
      <section className="portal">
        <div className="portal-inner">
          <div className="portal-copy" data-reveal>
            <div className="eyebrow">Your client portal</div>
            <h2 className="sec-title left dark">Always know what we&apos;re doing for you</h2>
            <p className="sec-sub left dark">
              Every client gets their own login. No chasing us for updates, no guessing
              where the money goes.
            </p>
            <ul className="portal-list">
              {PORTAL.map((p, i) => (
                <li key={p.title} data-reveal style={{ "--d": `${0.1 + i * 0.1}s` } as Vars}>
                  <strong>{p.title}</strong><span>{p.desc}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="portal-mock" data-reveal data-tilt aria-hidden>
            <div className="mock-top"><span /><span /><span /><div className="mock-url">Your Scramble portal</div></div>
            <div className="mock-body">
              <div className="mock-welcome">Welcome back</div>
              <div className="mock-tabs">
                <i className="mock-pill" />
                <span>Overview</span><span>Reports</span><span>Live data</span><span>Work</span>
              </div>
              {["Wins this month", "What's next", "What we've worked on"].map((h, i) => (
                <div className="mock-block" key={h} style={{ "--i": i } as Vars}>
                  <div className="mock-h">{h}</div>
                  <div className="mock-line" style={{ width: `${86 - i * 12}%` }} />
                  <div className="mock-line" style={{ width: `${62 + i * 9}%` }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ─── Who we are ─── */}
      <section id="team" className="sec">
        <div className="sec-head" data-reveal>
          <div className="eyebrow">Who we are</div>
          <h2 className="sec-title">Two people, not a call centre</h2>
          <p className="sec-sub">
            Scramble is Herbie and Gabriel. You speak to us on the first call, and we&apos;re
            the people doing the work after it.
          </p>
        </div>
        <div className="team">
          {TEAM.map((t, i) => (
            <div className="person" key={t.name} data-reveal data-spot style={{ "--d": `${i * 0.12}s` } as Vars}>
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

      {/* ─── CTA ─── */}
      <section className="cta">
        <div className="cta-glow" aria-hidden />
        <div className="cta-inner" data-reveal>
          <h2>Let&apos;s talk about <span className="gold-text">your business.</span></h2>
          <p>
            A free, no-pressure call. Tell us where you are and where you want to be, and
            we&apos;ll tell you honestly what we&apos;d do.
          </p>
          <div className="cta-actions">
            <Link href="/contact" className="btn-primary big">Book a free call <Arrow /></Link>
            <a href={CONTACT.whatsappHref} target="_blank" rel="noopener noreferrer" className="btn-glass big">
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

/** Headline words that rise in one after another on load */
function Words({ text, start = 0 }: { text: string; start?: number }) {
  return (
    <>
      {text.split(" ").map((w, i) => (
        <Fragment key={i}>
          <span className="w">
            <span style={{ "--d": `${0.12 + (start + i) * 0.07}s` } as Vars}>{w}</span>
          </span>{" "}
        </Fragment>
      ))}
    </>
  );
}

/** Words that light up one by one as the section scrolls through (*word* = gold) */
function ScrollWords({ text }: { text: string }) {
  const words = text.split(" ");
  return (
    <span className="sw" style={{ "--n": words.length } as Vars}>
      {words.map((w, i) => {
        const gold = w.startsWith("*") && w.endsWith("*");
        return (
          <span key={i} className={gold ? "sw-w gold" : "sw-w"} style={{ "--i": i } as Vars}>
            {gold ? w.slice(1, -1) : w}{" "}
          </span>
        );
      })}
    </span>
  );
}

type Shot = { src: string; width: number; height: number };

function Laptop({ shot, mode, alt, eager }: { shot: Shot; mode: "auto" | "progress"; alt: string; eager?: boolean }) {
  return (
    <div className="laptop">
      <div className="laptop-lid">
        <div className={`screen ${mode}`}>
          <Image
            src={shot.src}
            alt={alt}
            width={shot.width}
            height={shot.height}
            sizes="(max-width: 900px) 90vw, 760px"
            loading={eager ? "eager" : "lazy"}
            fetchPriority={eager ? "high" : "auto"}
          />
        </div>
      </div>
      <div className="laptop-base" />
    </div>
  );
}

function Phone({ shot, mode, alt, className, eager }: { shot: Shot; mode: "auto" | "progress"; alt: string; className?: string; eager?: boolean }) {
  return (
    <div className={`phone ${className ?? ""}`}>
      <div className={`screen phone-screen ${mode}`}>
        <Image src={shot.src} alt={alt} width={shot.width} height={shot.height} sizes="200px" loading={eager ? "eager" : "lazy"} />
      </div>
    </div>
  );
}

function Arrow() {
  return (
    <svg className="arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Check() {
  return (
    <span className="tick" aria-hidden>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
        <path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function Plus() {
  return (
    <span className="tick gold" aria-hidden>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
        <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
      </svg>
    </span>
  );
}

const icon = (d: string): ReactNode => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
    <path d={d} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/* ─── Content ─── */

const MARQUEE = ["Website design", "SEO", "Google Ads", "Meta Ads", "Content days", "Local listings"];
const MARQUEE_2 = ["Built for phones", "Found on Google", "Monthly reports", "Real people", "Local businesses"];

const PACKAGE = [
  { title: "Website design & build", desc: "A fast, mobile-first site designed around your business." },
  { title: "Keyword research", desc: "We find the searches your customers actually type." },
  { title: "Ongoing SEO", desc: "Monthly work to climb Google and stay there." },
  { title: "Monthly report & client portal", desc: "Plain-English results and a log of everything we've done." },
];

const SERVICES = [
  {
    title: "Website design & build",
    desc: "Custom-designed websites that look premium, load fast and turn visitors into enquiries. Designed around your business, never a template.",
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
    title: "Content days & social",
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
  @property --ang { syntax: '<angle>'; inherits: false; initial-value: 0deg; }

  .sc-root.home {
    --ink: #050b16; --navy: #0a1628; --navy-2: #0f2140; --line: rgba(255,255,255,0.08);
    --txt: #eaf1fb; --mut: #9db0c9; --blue: #4a9eff; --blue-2: #2d7fe0; --gold: #f4b942;
    --ease: cubic-bezier(.2,.7,.2,1);
    background: var(--ink); color: var(--txt); overflow-x: clip;
  }
  :where(.home) :where(h1, h2, h3, p, ul, ol) { margin: 0; }
  .eyebrow { display: inline-block; font-size: 13px; font-weight: 700; letter-spacing: 1.6px; text-transform: uppercase; color: var(--blue); margin-bottom: 16px; }

  /* ── Buttons ── */
  .btn-primary, .btn-glass, .btn-white {
    display: inline-flex; align-items: center; justify-content: center; gap: 10px;
    font-size: 16px; font-weight: 700; text-decoration: none; padding: 15px 26px; border-radius: 14px;
    transition: transform .3s var(--ease), box-shadow .3s var(--ease), background .3s;
  }
  .btn-primary { color: white; background: linear-gradient(135deg, #4a9eff 0%, #2d7fe0 100%); box-shadow: 0 14px 34px rgba(45,127,224,.45), inset 0 1px 0 rgba(255,255,255,.3); }
  .btn-primary:hover { transform: translateY(-2px); box-shadow: 0 20px 44px rgba(45,127,224,.6), inset 0 1px 0 rgba(255,255,255,.3); }
  .btn-glass { color: var(--txt); background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.16); backdrop-filter: blur(10px); }
  .btn-glass:hover { background: rgba(255,255,255,.12); transform: translateY(-2px); }
  .btn-white { color: #1f6cc8; background: white; box-shadow: 0 12px 30px rgba(0,0,0,.25); }
  .btn-white:hover { transform: translateY(-2px); }
  .btn-primary.big, .btn-glass.big { padding: 18px 30px; font-size: 17px; }
  .arrow { transition: transform .3s var(--ease); }
  a:hover > .arrow { transform: translateX(4px); }

  /* ── Reveal on scroll ── */
  [data-reveal] { transition: opacity 1s var(--ease) var(--d, 0s), transform 1s var(--ease) var(--d, 0s); }
  .motion-ready [data-reveal]:not([data-in]) { opacity: 0; transform: translateY(34px); }

  /* ── Load animations ── */
  .rise { animation: rise 1.1s var(--ease) both; animation-delay: var(--d, 0s); }
  @keyframes rise { from { opacity: 0; transform: translateY(26px); } to { opacity: 1; transform: none; } }

  /* ── Hero ──
     A real photo of the Only Vans site on a laptop (made with Higgsfield),
     full-bleed. Text sits on a calm, shaded left side; the photo settles
     in slowly and drifts back as you scroll, for depth without busyness. */
  .hero {
    position: relative; isolation: isolate; overflow: hidden;
    min-height: min(100svh, 940px); display: flex; align-items: center;
    padding: 130px 24px 110px; text-align: left;
    background: radial-gradient(ellipse 60% 70% at 72% 46%, #0b1a36 0%, var(--ink) 72%);
  }
  .hero-media {
    position: absolute; z-index: -2; right: -3%; top: 50%; width: min(80vw, 1480px); aspect-ratio: 2400 / 1357;
    translate: 0 -47%;
    transform: translateY(calc(var(--p, 0) * 90px)) scale(calc(1 + var(--p, 0) * .06));
    -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 30%, #000 94%, transparent 100%), linear-gradient(180deg, transparent 0%, #000 16%, #000 80%, transparent 100%);
    -webkit-mask-composite: source-in;
            mask-image: linear-gradient(90deg, transparent 0%, #000 30%, #000 94%, transparent 100%), linear-gradient(180deg, transparent 0%, #000 16%, #000 80%, transparent 100%);
            mask-composite: intersect;
  }
  .hero-img { object-fit: cover; animation: heroSettle 2.6s var(--ease) both, heroDrift 28s ease-in-out 2.6s infinite alternate; }
  @keyframes heroSettle { from { opacity: 0; transform: scale(1.12); } to { opacity: 1; transform: scale(1.02); } }
  @keyframes heroDrift { from { transform: scale(1.02); } to { transform: scale(1.06) translateX(-1%); } }
  .hero-shade {
    position: absolute; inset: 0; z-index: -1; pointer-events: none;
    background:
      linear-gradient(90deg, rgba(5,11,22,.7) 0%, rgba(5,11,22,.45) 30%, rgba(5,11,22,0) 50%),
      linear-gradient(180deg, rgba(5,11,22,0) 78%, var(--ink) 100%);
  }
  .hero-copy {
    position: relative; width: 100%; max-width: 1180px; margin: 0 auto;
    transform: translateY(calc(var(--p, 0) * -50px)); opacity: calc(1 - var(--p, 0) * 0.9);
  }
  .hero-text { max-width: 600px; }
  .pill {
    display: inline-flex; align-items: center; gap: 10px; padding: 8px 16px; border-radius: 999px;
    font-size: 14px; font-weight: 600; color: #cfe0f7; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12);
    margin-bottom: 26px; backdrop-filter: blur(8px);
  }
  .pill-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--blue); flex-shrink: 0; box-shadow: 0 0 0 4px rgba(74,158,255,.18); }

  .hero-title { font-size: clamp(38px, 4.6vw, 64px); font-weight: 800; line-height: 1.05; letter-spacing: -0.04em; color: white; margin-bottom: 24px; }
  .hero-title .l1, .hero-title .l2 { display: block; text-wrap: balance; }
  .w { display: inline-block; overflow: hidden; vertical-align: bottom; padding: 0 0 .1em; margin-bottom: -.1em; }
  .w > span { display: inline-block; animation: wordUp 1.1s var(--ease) both; animation-delay: var(--d); }
  @keyframes wordUp { from { transform: translateY(110%); opacity: 0; } to { transform: none; opacity: 1; } }
  .gold-line .w > span, .gold-text { color: var(--gold); }
  .gold-text {
    background: linear-gradient(100deg, #f4b942 0%, #f4b942 38%, #fff0c4 50%, #f4b942 62%, #f4b942 100%);
    background-size: 220% 100%; -webkit-background-clip: text; background-clip: text; color: transparent;
    animation: shimmer 6s linear infinite;
  }
  @keyframes shimmer { from { background-position: 100% 0; } to { background-position: -120% 0; } }
  .hero-sub { font-size: clamp(17px, 1.45vw, 19px); line-height: 1.7; color: #c6d4e8; max-width: 500px; margin: 0 0 34px; }
  .hero-actions { display: flex; gap: 14px; flex-wrap: wrap; }
  .hero-caption {
    position: absolute; right: 0; bottom: -70px; display: inline-flex; align-items: center; gap: 9px;
    font-size: 13px; font-weight: 600; color: #9db0c9; text-decoration: none; transition: color .2s;
  }
  .hero-caption:hover { color: white; }
  .cap-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--gold); }

  /* ── Devices ── */
  .laptop-lid { background: #0d1626; border-radius: 16px 16px 6px 6px; padding: 12px 12px 14px; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 50px 120px rgba(0,0,0,.55), 0 0 0 1px rgba(0,0,0,.4), 0 30px 80px rgba(45,127,224,.18); }
  .laptop-base { height: 16px; margin: 0 -7%; border-radius: 0 0 18px 18px; background: linear-gradient(180deg, #2a3a55, #121d30); box-shadow: 0 20px 40px rgba(0,0,0,.5); position: relative; }
  .laptop-base::before { content: ''; position: absolute; left: 50%; top: 0; width: 16%; height: 6px; transform: translateX(-50%); border-radius: 0 0 8px 8px; background: #0b1424; }
  .screen { position: relative; overflow: hidden; container-type: size; background: white; }
  .laptop .screen { aspect-ratio: 16 / 10; border-radius: 6px; }
  .screen img { position: absolute; top: 0; left: 0; width: 100%; height: auto; display: block; will-change: transform; }
  .screen.auto img { animation: screenScroll 30s ease-in-out infinite alternate; }
  .screen.progress img { transform: translateY(calc((-100% + 100cqh) * var(--p, 0))); }
  @keyframes screenScroll { 0%, 6% { transform: translateY(0); } 94%, 100% { transform: translateY(calc(-100% + 100cqh)); } }
  .phone { padding: 7px; border-radius: 30px; background: #0b1424; border: 1px solid rgba(255,255,255,.16); box-shadow: 0 40px 80px rgba(0,0,0,.6), inset 0 0 0 2px #1d2c44; }
  .phone-screen { aspect-ratio: 390 / 844; border-radius: 23px; }

  /* ── Marquee ── */
  .marquee { padding: 70px 0 40px; overflow: hidden; }
  .mq-row { overflow: hidden; -webkit-mask-image: linear-gradient(90deg, transparent, black 10%, black 90%, transparent); mask-image: linear-gradient(90deg, transparent, black 10%, black 90%, transparent); }
  .mq-track { display: flex; width: max-content; animation: marquee 38s linear infinite; }
  .mq-row.rev .mq-track { animation-direction: reverse; animation-duration: 44s; }
  .mq-track span { display: inline-flex; align-items: center; gap: 34px; padding-right: 34px; font-size: clamp(34px, 5.4vw, 72px); font-weight: 800; letter-spacing: -0.03em; white-space: nowrap; color: white; }
  .mq-row.rev .mq-track span { color: transparent; -webkit-text-stroke: 1.5px rgba(157,176,201,.45); }
  .mq-track i { font-style: normal; font-size: .45em; color: var(--gold); -webkit-text-stroke: 0; }
  @keyframes marquee { to { transform: translateX(-50%); } }

  /* ── Statement ── */
  .statement { padding: 90px 24px 120px; }
  .statement-text { max-width: 1040px; margin: 0 auto; font-size: clamp(28px, 4.2vw, 54px); font-weight: 800; line-height: 1.18; letter-spacing: -0.03em; }
  .sw-w { color: white; opacity: clamp(.14, calc(var(--p, 0) * (var(--n) + 6) - var(--i) - 2), 1); transition: opacity .2s linear; }
  .sw-w.gold { color: var(--gold); }

  /* ── Sections ── */
  .sec { padding: 110px 24px; scroll-margin-top: 30px; }
  .sec-head { text-align: center; max-width: 720px; margin: 0 auto 60px; }
  .sec-title { font-size: clamp(32px, 4.4vw, 54px); font-weight: 800; line-height: 1.08; letter-spacing: -0.035em; color: white; margin-bottom: 18px; }
  .sec-title.left { text-align: left; }
  .sec-title.dark { color: #0e1b30; }
  .sec-sub { font-size: 18px; line-height: 1.65; color: var(--mut); }
  .sec-sub.dark { color: #4f6079; }
  .sec-sub.left { margin-bottom: 30px; }

  /* ── Package ── */
  .package {
    position: relative; max-width: 1140px; margin: 0 auto; overflow: hidden;
    display: grid; grid-template-columns: 1fr 1fr; gap: 48px; align-items: center; padding: 54px;
    border-radius: 30px; border: 1.5px solid transparent;
    background: linear-gradient(140deg, #123a73 0%, #0d2448 55%, #0b1a33 100%) padding-box,
                conic-gradient(from var(--ang), rgba(74,158,255,.9), rgba(244,185,66,.9), rgba(74,158,255,.15), rgba(74,158,255,.9)) border-box;
    animation: spin 9s linear infinite;
    box-shadow: 0 40px 100px rgba(13, 50, 110, .45);
  }
  @keyframes spin { to { --ang: 360deg; } }
  [data-spot]::before {
    content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0; transition: opacity .4s;
    background: radial-gradient(480px circle at var(--mx, 50%) var(--my, 50%), rgba(74,158,255,.18), transparent 45%);
  }
  [data-spot]:hover::before { opacity: 1; }
  .package-copy, .package-list { position: relative; }
  .package-tag { display: inline-block; font-size: 12px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; background: var(--gold); color: #3d2a00; padding: 6px 12px; border-radius: 999px; margin-bottom: 18px; }
  .package h3 { font-size: clamp(28px, 3.2vw, 40px); font-weight: 800; letter-spacing: -0.03em; color: white; margin-bottom: 16px; }
  .package-copy p { font-size: 17px; line-height: 1.65; color: rgba(234,241,251,.82); margin-bottom: 28px; }
  .package-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 12px; }
  .package-list li { display: flex; gap: 14px; align-items: flex-start; padding: 16px 18px; border-radius: 16px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.1); }
  .package-list strong { display: block; font-size: 16px; color: white; margin-bottom: 3px; }
  .package-list span { font-size: 14px; line-height: 1.5; color: rgba(234,241,251,.72); }
  .package-list .addon { border-style: dashed; border-color: rgba(244,185,66,.55); }
  .tick { flex-shrink: 0; width: 22px; height: 22px; border-radius: 7px; margin-top: 1px; display: inline-flex; align-items: center; justify-content: center; background: linear-gradient(135deg, #7cb9ff, #2d7fe0); color: white; }
  .tick.gold { background: var(--gold); color: #3d2a00; }

  /* ── Bento services ── */
  .svc-label { max-width: 1140px; margin: 70px auto 22px; font-size: 13px; font-weight: 700; letter-spacing: 1.6px; text-transform: uppercase; color: var(--mut); text-align: center; }
  .bento { max-width: 1140px; margin: 0 auto; display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; }
  .svc {
    position: relative; overflow: hidden; padding: 30px 28px; border-radius: 24px;
    background: linear-gradient(180deg, rgba(255,255,255,.05), rgba(255,255,255,.02)); border: 1px solid var(--line);
  }
  .svc:hover { border-color: rgba(74,158,255,.35); }
  .svc-wide { grid-column: span 2; display: grid; grid-template-columns: 1fr 1.1fr; grid-template-rows: auto auto 1fr; column-gap: 28px; }
  .svc-wide .svc-top, .svc-wide h3, .svc-wide p { grid-column: 1; }
  .svc-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 22px; }
  .svc-icon { width: 46px; height: 46px; border-radius: 14px; display: flex; align-items: center; justify-content: center; color: var(--blue); background: rgba(74,158,255,.12); border: 1px solid rgba(74,158,255,.25); }
  .svc-num { font-size: 13px; font-weight: 700; color: rgba(157,176,201,.6); letter-spacing: 1px; }
  .svc h3 { font-size: 21px; font-weight: 700; color: white; margin-bottom: 10px; letter-spacing: -0.01em; }
  .svc p { font-size: 15px; line-height: 1.6; color: var(--mut); }
  .svc-peek { grid-column: 2; grid-row: 1 / span 3; align-self: end; margin: 0 -28px -30px 0; border-radius: 14px 0 0 0; overflow: hidden; border: 1px solid rgba(255,255,255,.12); border-right: 0; border-bottom: 0; transform: translateY(10px); transition: transform .6s var(--ease); box-shadow: 0 -20px 60px rgba(0,0,0,.35); }
  .svc-wide:hover .svc-peek { transform: translateY(0); }
  .svc-peek img { display: block; width: 100%; height: auto; }

  /* ── Showcase ── */
  .show { position: relative; height: 320vh; background: linear-gradient(180deg, var(--ink), #081428 30%, #081428 70%, var(--ink)); scroll-margin-top: 0; }
  .show-sticky { position: sticky; top: 0; height: 100vh; max-width: 1220px; margin: 0 auto; padding: 90px 24px 40px; display: grid; grid-template-columns: .9fr 1.25fr; gap: 56px; align-items: center; }
  .show-meta { font-size: 15px; font-weight: 600; color: var(--blue); margin-bottom: 16px; }
  .show-text { font-size: 17px; line-height: 1.7; color: var(--mut); margin-bottom: 26px; }
  .show-points { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 12px; margin-bottom: 30px; }
  .show-points li {
    display: flex; gap: 14px; align-items: baseline; font-size: 16px; line-height: 1.45; color: white;
    opacity: clamp(.25, calc(var(--p, 0) * 5.4 - var(--i) + .3), 1);
    transform: translateX(calc((1 - clamp(0, calc(var(--p, 0) * 5.4 - var(--i) + .3), 1)) * -10px));
  }
  .pt-num { font-size: 12px; font-weight: 800; color: var(--gold); letter-spacing: 1px; }
  .show-devices { position: relative; padding-right: 13%; }
  .show-glow { position: absolute; inset: 10% 5%; background: radial-gradient(closest-side, rgba(45,127,224,.45), transparent); filter: blur(40px); z-index: 0; }
  .show-devices .laptop { position: relative; z-index: 1; }
  .show-phone { position: absolute; z-index: 2; width: 23%; right: 0; bottom: -8%; }
  .show-bar { position: absolute; bottom: 0; left: 50%; width: 100vw; transform: translateX(-50%); height: 3px; background: rgba(255,255,255,.06); }
  .show-bar span { display: block; height: 100%; width: calc(var(--p, 0) * 100%); background: linear-gradient(90deg, var(--blue), var(--gold)); }

  /* ── How it works ── */
  .how { position: relative; }
  .track { max-width: 1140px; margin: 0 auto 26px; height: 2px; background: rgba(255,255,255,.08); border-radius: 2px; overflow: hidden; }
  .track span { display: block; height: 100%; width: calc(var(--p, 0) * 130%); max-width: 100%; background: linear-gradient(90deg, var(--blue), var(--gold)); }
  .steps { list-style: none; padding: 0; max-width: 1140px; margin: 0 auto; display: grid; grid-template-columns: repeat(4, 1fr); gap: 18px; }
  .step {
    padding: 28px 24px; border-radius: 22px; background: rgba(255,255,255,.04); border: 1px solid var(--line);
    opacity: clamp(.3, calc(var(--p, 0) * 6 - var(--i) * 1.2), 1);
    transform: translateY(calc((1 - clamp(0, calc(var(--p, 0) * 6 - var(--i) * 1.2), 1)) * 24px));
  }
  .step-num { width: 44px; height: 44px; border-radius: 13px; margin-bottom: 20px; display: flex; align-items: center; justify-content: center; font-size: 19px; font-weight: 800; color: white; background: linear-gradient(135deg, #4a9eff, #2d7fe0); box-shadow: 0 10px 26px rgba(45,127,224,.45); }
  .step h3 { font-size: 20px; font-weight: 700; color: white; margin-bottom: 8px; }
  .step p { font-size: 15px; line-height: 1.6; color: var(--mut); }

  /* ── Portal (light) ── */
  .portal { padding: 120px 24px; background: linear-gradient(180deg, #f4f9ff 0%, #e4effd 100%); color: #16243a; border-radius: 40px 40px 0 0; }
  .portal + .sec { padding-top: 120px; }
  .portal-inner { max-width: 1140px; margin: 0 auto; display: grid; grid-template-columns: 1fr 1.05fr; gap: 64px; align-items: center; }
  .portal-list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 18px; }
  .portal-list li { padding-left: 18px; border-left: 3px solid var(--blue); }
  .portal-list strong { display: block; font-size: 17px; color: #0e1b30; margin-bottom: 4px; }
  .portal-list span { font-size: 15px; line-height: 1.55; color: #4f6079; }
  .portal-mock {
    background: white; border-radius: 20px; overflow: hidden; border: 1px solid rgba(122,178,255,.3);
    box-shadow: 0 50px 100px rgba(45,127,224,.22);
    transform: perspective(1400px) rotateY(calc(-8deg + var(--ry, 0deg))) rotateX(calc(4deg + var(--rx, 0deg)));
    transition: transform .3s ease-out, opacity 1s var(--ease) var(--d, 0s);
  }
  .mock-top { display: flex; align-items: center; gap: 7px; padding: 13px 16px; background: #eef4fc; }
  .mock-top > span { width: 10px; height: 10px; border-radius: 50%; background: #c8d6ea; }
  .mock-url { margin-left: 12px; font-size: 12px; font-weight: 600; color: #5a6b82; }
  .mock-body { padding: 26px; }
  .mock-welcome { font-size: 24px; font-weight: 800; color: #16243a; margin-bottom: 16px; letter-spacing: -0.02em; }
  .mock-tabs { position: relative; display: grid; grid-template-columns: repeat(4, 1fr); background: #f2f6fc; border-radius: 10px; padding: 4px; margin-bottom: 18px; }
  .mock-tabs span { position: relative; z-index: 1; text-align: center; font-size: 12px; font-weight: 700; color: #5a6b82; padding: 7px 4px; }
  .mock-pill { position: absolute; z-index: 0; top: 4px; bottom: 4px; left: 4px; width: calc((100% - 8px) / 4); border-radius: 8px; background: white; box-shadow: 0 4px 12px rgba(45,127,224,.18); animation: tabs 10s var(--ease) infinite; }
  @keyframes tabs { 0%,20% { transform: translateX(0); } 25%,45% { transform: translateX(100%); } 50%,70% { transform: translateX(200%); } 75%,95% { transform: translateX(300%); } 100% { transform: translateX(0); } }
  .mock-block { padding: 14px 16px; border-radius: 12px; border: 1px solid #e3eaf4; margin-bottom: 10px; }
  .mock-h { font-size: 13px; font-weight: 700; color: #16243a; margin-bottom: 10px; }
  .mock-line { height: 8px; border-radius: 4px; margin-bottom: 7px; background: linear-gradient(90deg, #e6eef9 0%, #d3e3f8 40%, #e6eef9 80%); background-size: 200% 100%; animation: skel 2.4s linear infinite; animation-delay: calc(var(--i) * .3s); }
  @keyframes skel { from { background-position: 100% 0; } to { background-position: -100% 0; } }

  /* ── Team ── */
  .team { max-width: 860px; margin: 0 auto; display: grid; grid-template-columns: 1fr 1fr; gap: 22px; }
  .person { position: relative; overflow: hidden; text-align: center; padding: 38px 30px; border-radius: 26px; background: rgba(255,255,255,.04); border: 1px solid var(--line); }
  .person-photo { width: 152px; height: 152px; border-radius: 50%; margin: 0 auto 22px; padding: 4px; background: conic-gradient(from var(--ang), #2d7fe0, #f4b942, #4a9eff, #2d7fe0); animation: spin 6s linear infinite; box-shadow: 0 20px 50px rgba(45,127,224,.3); }
  .person-photo span { width: 100%; height: 100%; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: #0f2140; font-size: 52px; font-weight: 800; color: white; }
  .person h3 { font-size: 24px; font-weight: 800; color: white; }
  .person-role { font-size: 14px; font-weight: 700; color: var(--gold); margin: 6px 0 14px; }
  .person p { font-size: 15px; line-height: 1.65; color: var(--mut); }

  /* ── CTA ── */
  .cta { position: relative; padding: 140px 24px 150px; text-align: center; overflow: hidden; isolation: isolate; }
  .cta-glow { position: absolute; left: 50%; top: 50%; width: 900px; height: 900px; transform: translate(-50%, -50%); z-index: -1; border-radius: 50%; background: radial-gradient(closest-side, rgba(45,127,224,.5), rgba(45,127,224,.12) 55%, transparent); animation: breathe 7s ease-in-out infinite; }
  @keyframes breathe { 50% { transform: translate(-50%, -50%) scale(1.12); opacity: .8; } }
  .cta-inner { max-width: 860px; margin: 0 auto; }
  .cta h2 { font-size: clamp(38px, 6vw, 80px); font-weight: 800; line-height: 1.04; letter-spacing: -0.045em; color: white; margin-bottom: 22px; }
  .cta p { font-size: 19px; line-height: 1.6; color: var(--mut); max-width: 580px; margin: 0 auto 36px; }
  .cta-actions { display: flex; gap: 14px; justify-content: center; flex-wrap: wrap; margin-bottom: 24px; }
  .cta-email { color: #cfe0f7; font-weight: 600; font-size: 15px; overflow-wrap: anywhere; }

  /* ── Responsive ── */
  @media (max-width: 1000px) {
    .hero { min-height: auto; display: block; padding: 70px 24px 64px; }
    .hero-media { position: relative; right: auto; top: auto; translate: none; width: auto; aspect-ratio: 2400 / 1250; margin: 0 -24px;
      -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 12%, #000 72%, transparent 100%);
              mask-image: linear-gradient(180deg, transparent 0%, #000 12%, #000 72%, transparent 100%); }
    .hero-shade { display: none; }
    .hero-copy { margin-top: -24px; }
    .hero-caption { position: static; margin-top: 24px; }
    .show { height: auto; }
    .show-sticky { position: static; height: auto; grid-template-columns: 1fr; padding: 100px 24px 110px; gap: 48px; }
    .show-devices { order: -1; max-width: 640px; width: 100%; margin: 0 auto; }
    .screen.progress img { animation: screenScroll 30s ease-in-out infinite alternate; }
    .show-points li { opacity: 1; transform: none; }
    .show-bar { display: none; }
    .package { grid-template-columns: 1fr; padding: 40px 30px; }
    .bento { grid-template-columns: 1fr 1fr; }
    .svc-wide { grid-column: span 2; }
    .steps { grid-template-columns: 1fr 1fr; }
    .portal-inner { grid-template-columns: 1fr; gap: 48px; }
    .portal-mock { transform: none; }
  }
  @media (max-width: 680px) {
    .hero { padding: 64px 16px 56px; }
    .hero-media { aspect-ratio: auto; height: 70vw; margin: 0 -16px; }
    .hero-img { object-position: 70% 50%; }
    .hero-copy { margin-top: -18px; }
    .pill { font-size: 12px; padding: 7px 12px; gap: 8px; }
    .hero-actions a { flex: 1 1 100%; }
    .sec { padding: 80px 16px; }
    .statement { padding: 60px 16px 90px; }
    .package { padding: 30px 20px; border-radius: 24px; }
    .bento, .steps, .team { grid-template-columns: 1fr; }
    .svc-wide { grid-column: auto; display: block; }
    .svc-peek { margin: 24px -28px -30px 0; }
    .show-sticky { padding: 80px 16px 90px; }
    .show-phone { width: 28%; }
    .portal { padding: 80px 16px; border-radius: 28px 28px 0 0; }
    .cta { padding: 100px 16px 110px; }
    .cta-actions a { flex: 1 1 100%; }
  }

  @media (prefers-reduced-motion: reduce) {
    .home *, .home *::before, .home *::after { animation: none !important; transition: none !important; }
    .screen.progress img, .screen.auto img { transform: none; }
  }
`;
