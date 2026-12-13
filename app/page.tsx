import Link from "next/link";

export default function Home() {
  return (
    <main className="wq-public-home">
      <section className="wq-public-card" aria-labelledby="wq-public-title">
        <p className="wq-admin-eyebrow">WRENQUE</p>
        <p className="wq-public-tagline">Your game. Your queue.<br />Your court, organized.</p>
        <h1 id="wq-public-title">Welcome to Wrenque</h1>
        <div className="wq-public-actions">
          <Link className="wq-public-owner" href="/login">Sign in as Court Owner</Link>
          <Link className="wq-public-player" href="/player/login">Log in as a User</Link>
        </div>
      </section>
    </main>
  );
}
