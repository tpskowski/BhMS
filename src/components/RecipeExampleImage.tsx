import { useRef } from "react";
import { X } from "lucide-react";
import type { PaintRecipe } from "../types";

export function RecipeExampleImage({ image }: { image: NonNullable<PaintRecipe["image"]> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button className="recipe-example-preview" type="button" onClick={() => dialog.current?.showModal()} aria-label="Enlarge example image">
      <img src={image.dataUrl} alt={image.alt} />
      <span>View example</span>
    </button>
    <dialog ref={dialog} className="recipe-image-dialog" aria-label="Example paint scheme" onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <button className="icon-button" type="button" onClick={() => dialog.current?.close()} aria-label="Close example image"><X size={20} /></button>
      <img src={image.dataUrl} alt={image.alt} />
      <p>{image.alt}</p>
    </dialog>
  </>;
}
