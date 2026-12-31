import { CategoryProvider } from "../components/CategoryContext";
import { useEffect } from "react";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource-variable/dm-sans";
import "@openuidev/react-ui/components.css";
import "../market.css";
import "../events.css";
import "../admin.css";
import "../navigation.css";
import "../explore.css";
import "../design.css";
import "../scholar.css";
import "../checkout.css";
import "../product-management.css";
import Head from "next/head";
export default function App({ Component, pageProps }) {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return (
    <>
      <Head>
        <title>AKIBA</title>
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
        <link
          rel="icon"
          href="/favicon-32x32.png"
          type="image/png"
          sizes="32x32"
        />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any" />
        <link
          rel="apple-touch-icon"
          sizes="180x180"
          href="/apple-touch-icon.png"
        />
        <meta name="theme-color" content="#fffefa" />
      </Head>
      <CategoryProvider rows={pageProps.categoryRows}>
        <Component {...pageProps} />
      </CategoryProvider>
    </>
  );
}
