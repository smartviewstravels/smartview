import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Page not found — Smart View Travel",
  description: "The page you opened does not exist.",
};

// Served at the routing level for URLs that match no route. It bypasses
// the root layout (which reads the session), so it carries its own
// document shell and styles.
export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body>
        <main className="page">
          <div style={{ maxWidth: 440, margin: "60px auto 0 auto" }}>
            <div className="card" style={{ textAlign: "center" }}>
              <div style={{ marginBottom: 12 }}>
                {/* Plain img: this page renders outside the app shell. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/logo.png"
                  alt="Smart View Travel logo"
                  width={80}
                  height={80}
                  style={{ borderRadius: "50%", display: "block", margin: "0 auto" }}
                />
              </div>
              <h1 style={{ margin: "0 0 8px" }}>Page not found</h1>
              <p className="note" style={{ marginBottom: 20 }}>
                The page you opened does not exist. It may have been moved,
                or the link may be old.
              </p>
              <a href="/" className="btn-primary" style={{ display: "inline-block" }}>
                Go to Dashboard
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
