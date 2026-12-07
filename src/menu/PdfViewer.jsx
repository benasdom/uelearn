import { useState, useEffect, useRef, useCallback } from "react";
import "../features/styles/studio.css";

// Past-question PDF viewer.
//
// Desktop: the PDF itself in an iframe.
// Phones:  Google's viewer wraps the PDF, because mobile browsers (iOS Safari
//          especially) only show the first page of a raw PDF in an iframe.
//
// The frame is ALWAYS visible. (It used to be hidden with opacity: 0 on phones,
// which is what made the PDF vanish.) While it loads, a page-shaped skeleton
// sits on top; if it is slow or blank the student gets Retry / Open buttons
// instead of an empty screen.

const SLOW_MS = 9000   // show "taking long?" actions
const GIVE_UP_MS = 16000 // never leave the top bar waiting on the frame

export default function PdfViewer({ url, setIframeLoaded }) {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches
  );
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("loading"); // loading | slow | ready
  const fullUrl = `${url}`;
  const readyRef = useRef(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 768px)");
    setIsMobile(mediaQuery.matches);
    const handler = (e) => setIsMobile(e.matches);
    mediaQuery.addEventListener("change", handler);
    return () => mediaQuery.removeEventListener("change", handler);
  }, []);

  const markReady = useCallback(() => {
    readyRef.current = true;
    setStatus("ready");
    setTimeout(() => setIframeLoaded?.(true), 500);
  }, [setIframeLoaded]);

  // Each (re)load: start the slow / give-up clocks.
  useEffect(() => {
    readyRef.current = false;
    setStatus("loading");
    const slow = setTimeout(() => { if (!readyRef.current) setStatus("slow"); }, SLOW_MS);
    const giveUp = setTimeout(() => { if (!readyRef.current) setIframeLoaded?.(true); }, GIVE_UP_MS);
    return () => { clearTimeout(slow); clearTimeout(giveUp); };
  }, [attempt, isMobile, fullUrl, setIframeLoaded]);

  const src = isMobile
    ? `https://docs.google.com/viewer?embedded=true&url=${encodeURIComponent(fullUrl)}${attempt ? `&r=${attempt}` : ""}`
    : fullUrl;

  return (
    <div className="pv-root">
      <iframe
        key={`${isMobile}-${attempt}`}
        className="loadpdf pv-frame"
        src={src}
        title={isMobile ? "Mobile View" : "Laptop View"}
        onLoad={markReady}
        allow="fullscreen"
      />

      <div className={`pv-skel ${status === "ready" ? "is-done" : ""}`} aria-hidden={status === "ready"} role="status">
        <div className="pv-skel__status">
          <span className="pv-spin" />
          {status === "slow" ? "Still loading — large papers can take a moment…" : "Loading the past question…"}
        </div>
        {[0, 1].map((p) => (
          <div className="pv-page" key={p}>
            <span className="st-skel" style={{ height: 16, width: "55%" }} />
            <span className="st-skel" style={{ height: 11, width: "92%" }} />
            <span className="st-skel" style={{ height: 11, width: "84%" }} />
            <span className="st-skel" style={{ height: 11, width: "90%" }} />
            <span className="st-skel" style={{ height: 11, width: "62%" }} />
            <span className="st-skel" style={{ height: 90, width: "100%", marginTop: 6 }} />
          </div>
        ))}
      </div>

      {status === "slow" && (
        <div className="pv-actions">
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
          <a className="is-ghost" href={fullUrl} target="_blank" rel="noopener noreferrer">Open PDF in a new tab</a>
          <button type="button" className="is-ghost" onClick={() => setStatus("ready")}>Hide this</button>
        </div>
      )}
    </div>
  );
}


// import { useEffect, useState } from "react";
// import { Document, Page, pdfjs } from "react-pdf";

// pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;
// // CSS styles to support "all at once" scrolling
// import "react-pdf/dist/esm/Page/AnnotationLayer.css";
// import "react-pdf/dist/esm/Page/TextLayer.css";

// export default function PdfViewer({ url, setIframeLoaded }) {
//   const [numPages, setNumPages] = useState(null);
//   const [togpdf, settogpdf] = useState(true);

//   function onDocumentLoadSuccess({ numPages }) {
//     setNumPages(numPages);
//     // Short timeout ensures the first few pages have started rendering
//     setTimeout(() => setIframeLoaded(true), 1000);
//   }
// const handleRemount=()=>{
//   settogpdf(false)
//   setTimeout(() => settogpdf(true), 100);
// }

//   return (
//     <div className="pdf-container" style={{ width: '100%', height: '100vh', overflowY: 'auto', background: '#160d1f' }}>
//      {togpdf && <Document
//         file={url}
//         onLoadSuccess={onDocumentLoadSuccess}
//         loading={<div className="" style={{margin:"auto"}}><div className="nbtn refloader" style={{width:"fit-content",margin:"auto",padding:10}}>...Loading</div></div>}
//         error={<div className="nbtn" onLoad={handleRemount}>Failed to load PDF. Please try again.</div>}
//       >
//         {/* This loop renders all pages in a vertical stack "at a go" */}
//         {Array.from(new Array(numPages), (el, index) => (
//           <div key={`page_container_${index + 1}`} style={{ marginBottom: '10px', display: 'flex', justifyContent: 'center' }}>
//             <Page
//               pageNumber={index + 1}
//               // Automatically fits to the width of the screen
//               width={window.innerWidth > 800 ? 800 : window.innerWidth - 20}
//               renderTextLayer={true}
//               renderAnnotationLayer={true}
//             />
//           </div>
//         ))}
//       </Document>}
//     </div>
//   );
// }