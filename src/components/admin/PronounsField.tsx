/**
 * Les pronoms d'un artiste, dans sa fiche et sur sa page d'envoi : les plus courants en pastilles, à cocher d'un clic
 * (un second clic retire), et un champ pour les écrire autrement (« she/they »). Rien de coché ni d'écrit : rien ne
 * s'affiche sur le site.
 */
import { PRONOUNS, tidyPronouns } from "@parabole/cms/labels";
import { CheckIcon } from "@radix-ui/react-icons";
import { TextField } from "@radix-ui/themes";

export function PronounsField({ id, value, invalid, onChange }: { id: string; value: string; invalid?: boolean; onChange(value: string): void }) {
  const current = tidyPronouns(value).toLocaleLowerCase("fr");
  return (
    <div className="admin-choices">
      {PRONOUNS.choices.map((choice) => {
        const picked = current === choice;
        return (
          <button key={choice} type="button" className="admin-choice" aria-pressed={picked} onClick={() => onChange(picked ? "" : choice)}>
            {picked && <CheckIcon aria-hidden />}
            {choice}
          </button>
        );
      })}
      <TextField.Root
        id={id}
        size="2"
        className="admin-pronouns-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={PRONOUNS.max}
        placeholder="ou écris-les : she/they…"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        color={invalid ? "red" : undefined}
      />
    </div>
  );
}
