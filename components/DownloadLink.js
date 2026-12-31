import { Download } from "lucide-react";

export default function DownloadLink({ href, className, title, kind }) {
  const label = kind === "pdf" ? "Download PDF" : "Download";
  return (
    <a className={className} href={href} aria-label={label + " · " + title}>
      <Download aria-hidden="true" size={17} />
      {label}
    </a>
  );
}
