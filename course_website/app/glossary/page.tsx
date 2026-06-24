import Link from "next/link";
import { Header, Footer } from "@/components/Chrome";
import { GLOSSARY } from "@/content/glossary";

export const metadata = { title: "Glossary · DSO-576" };

export default function GlossaryPage() {
  return (
    <>
      <Header />
      <main className="container">
        <div className="page-head">
          <h1>Plain-language glossary</h1>
          <p className="muted">
            Every computer word in this guide, explained simply. Back to the{" "}
            <Link href="/">setup guide</Link>.
          </p>
        </div>
        {GLOSSARY.map((t) => (
          <div key={t.term} className="gloss-entry">
            <b>{t.term}</b> — {t.def}
          </div>
        ))}
      </main>
      <Footer />
    </>
  );
}
