import { Print } from "./PageIntro";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  GraduationCap,
  ShieldCheck,
  Clock3,
} from "lucide-react";

export function VerificationNotice({ user }) {
  if (user.canSell) return null;
  const pending = user.vendorStatus === "pending";
  const rejected = user.vendorStatus === "rejected";
  const Icon = pending ? Clock3 : ShieldCheck;
  return (
    <section className="ak-verify">
      <Icon size={23} />
      <div>
        <strong>
          {pending
            ? "Verification in progress"
            : rejected
              ? "Update your seller details"
              : "Verify your details to publish"}
        </strong>
        <p>
          {pending
            ? "Keep working on your drafts while we review your details."
            : "Save private drafts now and finish your seller profile later. AKIBA checks your identity and payout details before you can publish."}
        </p>
        <a href={"/account?apply=1"}>
          {pending
            ? "Check status"
            : rejected
              ? "Review feedback"
              : "Verify seller details"}{" "}
          <ArrowRight size={16} />
        </a>
      </div>
    </section>
  );
}
export function SellerHome({ user, drafts }) {
  return (
    <main className="ak-wrap ug-page ug-stack ak-seller-home">
      <div>
        <span className="ak-kicker">Selling on AKIBA</span>
        <h1>Vendor dashboard</h1>
      </div>
      <nav className="ak-modes" aria-label="Create a listing">
        <a href="/create">
          <BookOpen size={22} />
          <span>
            New product<small>Books, files and more</small>
          </span>
          <ArrowRight size={17} />
        </a>
        <a href="/events/new">
          <CalendarDays size={22} />
          <span>
            New event<small>Free or paid tickets</small>
          </span>
          <ArrowRight size={17} />
        </a>
        <a href="/scholar/new">
          <GraduationCap size={22} />
          <span>
            New course<small>Lessons, quizzes and certificates</small>
          </span>
          <ArrowRight size={17} />
        </a>
      </nav>
      <VerificationNotice user={user} />
      <section className="ug-card ug-stack">
        <div className="ug-row">
          <h2>Recent drafts</h2>
          <a className="ug-link" href="/products">
            Manage products →
          </a>
        </div>
        {!drafts.products.length && !drafts.events.length && (
          <div className="ak-draft-empty">
            <Print art="journal" />
            <p>
              Start a product or event above. Your private drafts will appear
              here.
            </p>
          </div>
        )}
        {["products", "events"].map((kind) =>
          drafts[kind].map((item) => (
            <a
              key={item.id}
              className="ak-draft-row"
              href={"/" + kind + "/" + item.id + "/edit"}
            >
              <span>
                <small>{kind === "products" ? "Product" : "Event"}</small>
                {item.title}
              </span>
              <span>
                Edit <ArrowRight size={15} />
              </span>
            </a>
          )),
        )}
      </section>
    </main>
  );
}
