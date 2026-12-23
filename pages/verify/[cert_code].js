import { certificate } from "../../lib/courses";
export async function getServerSideProps({ params, res }) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  const cert = await certificate(params.cert_code);
  return cert ? { props: cert } : { notFound: true };
}
export default function Verify({ code, title, learner, issued, score }) {
  return (
    <main className="akiba ug-page core ug-stack">
      <a href="/">AKIBA</a>
      <section className="ug-card ug-stack">
        <span className="ak-badge">✓ Verified certificate</span>
        <h1>{learner}</h1>
        <h2>{title}</h2>
        <p>
          Passed with {score}% ·{" "}
          {new Date(Number(issued)).toISOString().slice(0, 10)}
        </p>
        <small>{code}</small>
        <a className="ak-cta" href={"/api/certificate?code=" + code}>
          Download PDF with QR code
        </a>
      </section>
    </main>
  );
}
