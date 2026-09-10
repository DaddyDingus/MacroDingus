import { lazy, Suspense, useState } from "react";
const QuickActionFlow = lazy(() => import("./QuickActionFlow"));

export default function LogWeightButton() {
  const [open, setOpen] = useState(false);
  return <>
    <button onClick={() => setOpen(true)} className="w-full rounded-full bg-accent text-black py-3 font-semibold">Log weight</button>
    {open && <Suspense fallback={null}><QuickActionFlow action="logWeight" onClose={() => setOpen(false)} /></Suspense>}
  </>;
}
