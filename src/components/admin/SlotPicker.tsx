/**
 * Choisir à la main le créneau d'un envoi (cms/README.md, 9.12) : toute la grille importée de Radio Cult, quel que soit
 * l'artiste ou le bloc. Les créneaux qui lui correspondent d'abord, puis ceux à venir, puis les derniers passés ; on
 * cherche par titre, artiste ou date. Un créneau déjà pris ou publié reste visible, grisé, avec sa raison.
 */
import { MagnifyingGlassIcon } from "@radix-ui/react-icons";
import { Badge, Dialog, Kbd, Link } from "@radix-ui/themes";
import { useEffect, useMemo, useState } from "react";
import { normalize } from "./text";
import type { SlotView } from "./types";

const TAKEN = { filled: "A déjà son émission", published: "Déjà publié" } as const;

export function SlotPicker({ open, slots, onPick, onClose }: { open: boolean; slots: SlotView[]; onPick(slot: SlotView): void; onClose(): void }) {
  const [query, setQuery] = useState("");
  // Chaque ouverture repart d'un champ vide.
  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const groups = useMemo(() => {
    const words = normalize(query).split(" ").filter(Boolean);
    const found = slots.filter((slot) => {
      const text = normalize(`${slot.title} ${slot.artists} ${slot.when}`);
      return words.every((word) => text.includes(word));
    });
    return [
      { label: "Proposés pour cet envoi", slots: found.filter((slot) => slot.suggested) },
      { label: "À venir", slots: found.filter((slot) => !slot.suggested && !slot.past) },
      // Le plus récent d'abord : c'est celui qu'on cherche.
      { label: "Déjà passés", slots: found.filter((slot) => !slot.suggested && slot.past).reverse() },
    ].filter((group) => group.slots.length);
  }, [slots, query]);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Content className="admin-palette" align="start" maxWidth="560px" aria-describedby={undefined}>
        <Dialog.Title size="3" mb="0" className="admin-slot-title">
          Choisir un créneau
        </Dialog.Title>
        <div className="admin-palette-search">
          <MagnifyingGlassIcon width="18" height="18" aria-hidden />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Un titre, un artiste, une date…" aria-label="Chercher un créneau" autoComplete="off" spellCheck={false} />
          <Kbd size="1" className="admin-palette-esc">
            esc
          </Kbd>
        </div>
        <div className="admin-palette-results">
          {groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label} className="admin-palette-group">
              <div className="admin-palette-group-label" aria-hidden>
                {group.label}
              </div>
              {group.slots.map((slot) => (
                <button key={slot.id} type="button" className="admin-palette-item admin-slot" disabled={slot.taken !== null} onClick={() => onPick(slot)}>
                  <span className="admin-palette-text">
                    <span className="admin-palette-label">{slot.title}</span>
                    <span className="admin-palette-hint">{[slot.when, slot.artists].filter(Boolean).join(" · ")}</span>
                  </span>
                  {slot.taken && <Badge color="gray">{TAKEN[slot.taken]}</Badge>}
                </button>
              ))}
            </div>
          ))}
          {!groups.length && <p className="admin-palette-note">{query.trim() ? `Aucun créneau pour « ${query.trim()} ».` : "Aucun créneau importé pour le moment."}</p>}
        </div>
        <div className="admin-palette-footer">
          <span>
            Il manque un créneau ? Pose-le dans Radio Cult, puis « Importer maintenant » depuis l'<Link href="/admin">accueil</Link>. L'import lit les 14 jours à
            venir.
          </span>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}
