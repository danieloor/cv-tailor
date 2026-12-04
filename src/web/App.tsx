import { useEffect, useState } from "react";
import { FIXED_SECTIONS, roleHeading, showsOrganisationLine, spans, type Bullet, type Cv } from "../server/cv";
import type { CvRecord, CvSummary } from "../server/db";

// The first screen: paste or upload a JD, press Generate, read the CV. Previous CVs are listed from the server.
export function App() {
  const [jd, setJd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<CvRecord | null>(null);
  const [previous, setPrevious] = useState<CvSummary[]>([]);

  const loadList = async () => setPrevious(await (await fetch("/api/cvs")).json());
  useEffect(() => {
    loadList().catch(() => setError("Could not load previous CVs."));
  }, []);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/cvs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jd }) });
      const body = await res.json();
      if (!res.ok) return setError(body.message ?? "Generate failed.");
      setShown(body);
      await loadList();
    } catch (e) {
      setError(`Generate failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function open(id: number) {
    const res = await fetch(`/api/cvs/${id}`);
    const body = await res.json();
    if (!res.ok) return setError(body.message ?? "Could not open that CV.");
    setShown(body);
  }

  // An uploaded .docx or .md JD fills the box with the server's Markdown; a refused file changes nothing.
  async function uploadJd(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = ""; // so the same file can be picked again
    if (!file) return;
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/jd/file", { method: "POST", body: form });
      const body = await res.json();
      if (!res.ok) return setError(body.message ?? "Upload failed.");
      setJd(body.markdown);
    } catch (e) {
      setError(`Upload failed: ${(e as Error).message}`);
    }
  }

  async function download(url: string, filename: string) {
    setError(null);
    try {
      const res = await fetch(url);
      if (!res.ok) return setError((await res.json().catch(() => ({}))).message ?? "Download failed.");
      const href = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement("a"), { href, download: filename });
      a.click();
      URL.revokeObjectURL(href);
      await loadList(); // a DOCX download makes the CV an application
    } catch (e) {
      setError(`Download failed: ${(e as Error).message}`);
    }
  }

  async function markInterviewed(id: number) {
    setError(null);
    try {
      const res = await fetch(`/api/cvs/${id}/interviewed`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) return setError(body.message ?? "Could not mark it as interviewed.");
      setPrevious((list) => list.map((p) => (p.id === id ? body : p)));
    } catch (e) {
      setError(`Could not mark it as interviewed: ${(e as Error).message}`);
    }
  }

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 760, margin: "1rem auto", padding: "0 1rem" }}>
      <h1>CV for a job description</h1>
      <label htmlFor="jd">Job description</label>
      <textarea
        id="jd"
        value={jd}
        onChange={(e) => setJd(e.target.value)}
        rows={10}
        style={{ width: "100%", boxSizing: "border-box", display: "block", fontFamily: "monospace" }}
      />
      <label style={{ display: "block", marginTop: "0.5rem" }}>
        Upload job description (.docx or .md){" "}
        <input type="file" accept=".docx,.md" onChange={(e) => uploadJd(e.currentTarget)} style={{ maxWidth: "100%" }} />
      </label>
      <button onClick={generate} disabled={busy || !jd.trim()} style={{ marginTop: "0.5rem" }}>
        {busy ? "Generating… this can take a minute" : "Generate"}
      </button>
      {error && (
        <div role="alert" style={{ marginTop: "1rem", padding: "0.75rem", border: "1px solid #b00", color: "#b00" }}>
          {error}
        </div>
      )}
      {previous.length > 0 && (
        <section>
          <h2>Previous CVs</h2>
          <ul>
            {previous.map((p) => (
              <li key={p.id}>
                <button onClick={() => open(p.id)} style={{ textAlign: "left" }}>
                  {p.title || "(untitled)"} · {new Date(p.createdAt).toLocaleString()}
                </button>
                {p.interviewed ? " Interviewed" : p.applied && (
                  <>
                    {" Applied "}
                    <button onClick={() => markInterviewed(p.id)}>Mark interviewed</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {shown && (
        <>
          <button onClick={() => download(`/api/cvs/${shown.id}/docx`, `CV-${shown.id}.docx`)} style={{ marginTop: "1rem" }}>
            Download DOCX
          </button>{" "}
          <button onClick={() => download(`/api/cvs/${shown.id}/coverage`, `coverage-${shown.id}.md`)} style={{ marginTop: "1rem" }}>
            Download coverage report
          </button>
          <CvView cv={shown.cv} />
        </>
      )}
    </main>
  );
}

function Bullets({ items }: { items: Bullet[] }) {
  return (
    <ul>
      {items.map((b, i) => (
        <li key={i}>
          <Rich text={b.text} />
          {b.flagged && <strong title="No source CV backs this bullet"> ⚑ unsourced</strong>}
        </li>
      ))}
    </ul>
  );
}

// Headings and their order come from the CV shape in src/server/cv.ts.
function CvView({ cv }: { cv: Cv }) {
  const [achievements, education, languages, personal, passions] = FIXED_SECTIONS;
  return (
    <article style={{ borderTop: "1px solid #ccc", marginTop: "1.5rem" }}>
      {cv.intro.profile.map((p, i) => (
        <p key={i}>
          <Rich text={p} />
        </p>
      ))}
      <h2>{achievements}</h2>
      <Bullets items={cv.intro.careerAchievements} />
      <h2>Areas of Expertise</h2>
      {cv.intro.expertise.items.map((item, i) => (
        <p key={i}>
          <strong>{item.label}</strong> <Rich text={item.text} />
        </p>
      ))}
      <p>
        <strong>{cv.intro.expertise.motto}</strong>
      </p>
      {cv.roles.map((r, i) => (
        <section key={i}>
          <h2>{roleHeading(r)}</h2>
          {showsOrganisationLine(r) && <p>|{r.organisation}|</p>}
          {r.summary && (
            <p style={{ whiteSpace: "pre-line" }}>
              <Rich text={r.summary} />
            </p>
          )}
          <Bullets items={r.bullets} />
        </section>
      ))}
      <h2>{education}</h2>
      {cv.education.map((e, i) => (
        <section key={i}>
          <h3>
            {e.title} {e.dates && `(${e.dates})`}
          </h3>
          <p>|{e.place}|</p>
          {e.text && <p>{e.text}</p>}
        </section>
      ))}
      <h2>{languages}</h2>
      <List items={cv.languages} />
      <h2>{personal}</h2>
      <List items={cv.personal} />
      <h2>{passions}</h2>
      <List items={cv.passions} />
    </article>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul>
      {items.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ul>
  );
}

// Emphasis in the CV's text (**like this**) shows bold on screen, as the DOCX highlights it.
function Rich({ text }: { text: string }) {
  return (
    <>
      {spans(text).map((s, i) => (s.emphasis ? <strong key={i}>{s.text}</strong> : <span key={i}>{s.text}</span>))}
    </>
  );
}
