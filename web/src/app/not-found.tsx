// Custom 404 (plan §7) — branded, helpful: says what happened and routes the
// student somewhere useful instead of the framework default. Server component;
// styled entirely with existing tokens/components (hero + home-cards).

export default function NotFound() {
  return (
    <div className="container">
      <div className="hero">
        <div className="kicker">USC Marshall · DSO 576</div>
        <p className="notfound-code" aria-hidden="true">
          404
        </p>
        <h1>That page doesn&rsquo;t exist</h1>
        <p className="lede">
          The link may be old — the course apps now live at one address. Everything is reachable
          from here:
        </p>
      </div>

      <div className="home-cards">
        <a className="home-card" href="/">
          <h3>Home</h3>
          <p>Sign in and pick up where you left off.</p>
        </a>
        <a className="home-card" href="/quiz">
          <h3>Practice quiz</h3>
          <p>This week&rsquo;s closed-book practice.</p>
        </a>
        <a className="home-card" href="/class">
          <h3>Class</h3>
          <p>The live in-class question and your history.</p>
        </a>
        <a className="home-card" href="/hw">
          <h3>Homework</h3>
          <p>This week&rsquo;s repo and due items.</p>
        </a>
        <a className="home-card" href="/calendar">
          <h3>Calendar</h3>
          <p>Your section&rsquo;s schedule and due dates.</p>
        </a>
        <a className="home-card" href="/me">
          <h3>My page</h3>
          <p>Weekly check-in, your week at a glance, history, and repos.</p>
        </a>
      </div>

      <p className="landing-help-line">
        Looking for something else? The <a href="/help">help page</a> has fixes and the glossary.
      </p>
    </div>
  );
}
