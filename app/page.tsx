import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: "Wrenque | Pickleball queues, courts and tournaments",
  description: "Manage pickleball check-in, doubles queues, and court assignments. Explore KitchenScore tournament scoring and DinkVision court replay.",
};

const dinkVision = "https://dink-vision-website.vercel.app";
const footerLinks = [
  ["Player guide", dinkVision + "/players"],
  ["Contact", "mailto:wrenlabsph@gmail.com"],
  ["Recording notice", dinkVision + "/privacy"],
  ["Facebook", "https://www.facebook.com/share/1JF4a8NTu8/?mibextid=wwXIfr"],
];

function DashboardLink() {
  return <Link className={styles.button} href="/wrenque">Open queuing dashboard <span aria-hidden="true">→</span></Link>;
}

function Steps({ title, items }: { title: string; items: [string, string][] }) {
  return (
    <ol aria-label={title} className={styles.steps}>
      {items.map(([icon, caption]) => (
        <li key={icon}>
          <Image src={`/landing/${icon}.webp`} alt="" width={96} height={80} />
          <span>{caption}</span>
        </li>
      ))}
    </ol>
  );
}

export default function Home() {
  return (
    <div className={styles.page}>
      <a className={styles.skip} href="#main">Skip to content</a>
      <header className={styles.header}>
        <Link href="/" className={styles.wordmark} aria-label="Wrenque home">Wrenque</Link>
        <nav aria-label="Sign in">
          <Link href="/login">Court owner sign in</Link>
          <Link href="/player/login" className={styles.playerLogin}>Player login</Link>
        </nav>
      </header>
      <main id="main">
        <section aria-labelledby="open-play">
          <div className={styles.hero}>
            <div className={styles.copy}>
              <h1 id="open-play">Know who’s playing.<br />See who’s next.</h1>
              <p>Manage pickleball check-in, doubles queues, and court assignments in one place.</p>
              <DashboardLink />
            </div>
            <div className={styles.court}>
              <Image src="/landing/court.webp" alt="Purple pickleball court in the afternoon sun" fill sizes="(max-width: 760px) 100vw, 52vw" preload />
              <div className={styles.board}>
                <h2>Sample court board</h2>
                <dl>
                  <div><dt>Court 1 · Playing</dt><dd>Alex + Sam vs Jo + Kai</dd></div>
                  <div><dt>Next in queue</dt><dd>Mia + Leo vs Ava + Ben</dd></div>
                </dl>
              </div>
            </div>
          </div>
          <div className={styles.strip}>
            <h2>How open play works</h2>
            <Steps title="Open play workflow" items={[[ "check-in", "Check players in" ], [ "court-icon", "Build the next game" ], [ "results", "Record the result" ]]} />
          </div>
        </section>
        <section aria-labelledby="tournament">
          <div className={styles.tournament}>
            <Image className={styles.tablet} src="/landing/kitchenscore.webp" alt="KitchenScore tournament scoreboard with Falcons serving against Riptide" width={1280} height={964} sizes="(max-width: 760px) 100vw, 54vw" />
            <div className={styles.copy}>
              <span className={styles.eyebrow}>Tournament preview</span>
              <h2 id="tournament">Umpire your court with KitchenScore.</h2>
              <p>Connect KitchenScore to your Wrenque tournament. Each match has an assigned umpire who calls the score and sends the result to the organizer.</p>
              <DashboardLink />
            </div>
          </div>
          <div className={styles.strip}>
            <Steps title="Tournament umpire workflow" items={[[ "assignment", "Get your assignment" ], [ "rally", "Score each rally" ], [ "submit", "Submit the result" ]]} />
          </div>
        </section>
        <section className={styles.replay} aria-labelledby="replay">
          <div className={styles.copy}>
            <div className={styles.logo}><Image src="/landing/dinkvision.png" alt="DinkVision" width={600} height={200} /></div>
            <h2 id="replay">Your game.<br />On replay.</h2>
            <p>Discover how DinkVision records pickleball matches so you can watch your rallies again.</p>
            <a className={styles.button} href={dinkVision}>Visit the DinkVision website <span aria-hidden="true">↗</span></a>
          </div>
          <div className={styles.replayArt}><Image src="/landing/replay.webp" alt="DinkVision recording screen with the camera ready on Court 01" width={969} height={583} sizes="(max-width: 760px) 100vw, 55vw" /></div>
        </section>
      </main>
      <footer className={styles.footer}>
        <div className={styles.credit}>
          <Image src="/landing/court-mark.webp" width={65} height={84} alt="" />
          <div><span className={styles.wordmark}>Wrenque</span><p>Powered by <strong>WrenLabs</strong></p></div>
        </div>
        <nav aria-label="Footer">
          {footerLinks.map(([label, href]) => <a key={label} href={href}>{label}<span aria-hidden="true">{label === "Facebook" ? "↗" : "→"}</span></a>)}
        </nav>
      </footer>
    </div>
  );
}
