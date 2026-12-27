import { BlockMath, InlineMath } from "react-katex";
import "katex/dist/katex.min.css";

export default function MathFormula({ block, ...props }) {
  const Formula = block ? BlockMath : InlineMath;
  return <Formula {...props} />;
}
