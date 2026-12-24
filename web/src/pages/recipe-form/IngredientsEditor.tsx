import { Plus, Trash2, X } from 'lucide-react';
import { Button } from '../../components/ui';
import { emptyIngredient, newKey, type FormErrors, type IngSection } from './state';
import { focusLater, IconButton, RowInput, type SetForm } from './formParts';

export function IngredientsEditor({ sections, setForm, errors }: { sections: IngSection[]; setForm: SetForm; errors: FormErrors }) {
  const updateSection = (key: string, change: (s: IngSection) => IngSection) => setForm((f) => ({ ...f, ingredients: f.ingredients.map((s) => (s.key === key ? change(s) : s)) }));

  return (
    <div className="flex flex-col gap-6">
      {sections.map((section, si) => (
        <div key={section.key} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <RowInput
              label={si === 0 ? 'Section name (optional)' : 'Section name'}
              placeholder={si === 0 ? 'Section name (optional, e.g. Main)' : 'Section name, e.g. Marinade or Sauce'}
              value={section.name}
              onChange={(e) => updateSection(section.key, (s) => ({ ...s, name: e.target.value }))}
              className="flex-1 [&_input]:font-semibold"
            />
            {sections.length > 1 && (
              <IconButton label="Remove section" onClick={() => setForm((f) => ({ ...f, ingredients: f.ingredients.filter((s) => s.key !== section.key) }))}>
                <Trash2 size={18} />
              </IconButton>
            )}
          </div>
          <div className="hidden grid-cols-[84px_100px_minmax(0,1fr)_minmax(0,1fr)_44px] gap-2 px-0.5 text-label font-semibold text-muted md:grid" aria-hidden="true">
            <span>Amount</span>
            <span>Unit</span>
            <span>Ingredient</span>
            <span>Note</span>
          </div>
          {section.items.map((row, ii) => {
            const set = (field: 'quantity' | 'unit' | 'name' | 'note', value: string) =>
              updateSection(section.key, (s) => ({ ...s, items: s.items.map((r) => (r.key === row.key ? { ...r, [field]: value } : r)) }));
            const addBelow = () => {
              const fresh = emptyIngredient();
              updateSection(section.key, (s) => {
                const items = [...s.items];
                items.splice(ii + 1, 0, fresh);
                return { ...s, items };
              });
              focusLater(`[data-focus="${fresh.key}"]`);
            };
            return (
              <div key={row.key} className="grid grid-cols-[84px_minmax(0,1fr)_44px] gap-2 border-b border-line pb-2 md:grid-cols-[84px_100px_minmax(0,1fr)_minmax(0,1fr)_44px] md:border-0 md:pb-0">
                <RowInput
                  label="Amount"
                  placeholder="Qty"
                  inputMode="decimal"
                  data-focus={row.key}
                  value={row.quantity}
                  onChange={(e) => set('quantity', e.target.value)}
                  error={errors[`${row.key}.quantity`]}
                />
                <RowInput label="Unit" placeholder="Unit" value={row.unit} onChange={(e) => set('unit', e.target.value)} />
                <IconButton label="Remove ingredient" onClick={() => updateSection(section.key, (s) => ({ ...s, items: s.items.filter((r) => r.key !== row.key) }))}>
                  <X size={18} />
                </IconButton>
                <RowInput
                  label="Ingredient"
                  placeholder="Ingredient"
                  value={row.name}
                  onChange={(e) => set('name', e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addBelow();
                    }
                  }}
                  error={errors[`${row.key}.name`]}
                  className="col-span-3 md:col-span-1 md:col-start-3 md:row-start-1"
                />
                <RowInput
                  label="Note"
                  placeholder="Note, e.g. finely chopped"
                  value={row.note}
                  onChange={(e) => set('note', e.target.value)}
                  className="col-span-3 md:col-span-1 md:col-start-4 md:row-start-1"
                />
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const fresh = emptyIngredient();
                updateSection(section.key, (s) => ({ ...s, items: [...s.items, fresh] }));
                focusLater(`[data-focus="${fresh.key}"]`);
              }}
            >
              <Plus size={14} aria-hidden="true" /> Add ingredient
            </Button>
          </div>
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        onClick={() => setForm((f) => ({ ...f, ingredients: [...f.ingredients, { key: newKey('g'), name: '', items: [emptyIngredient(), emptyIngredient()] }] }))}
      >
        <Plus size={14} aria-hidden="true" /> Add section (e.g. Marinade)
      </Button>
      <p className="text-secondary text-muted">Tip: press Enter in an ingredient name to add the next one. Amounts like 1/2 or 1½ work.</p>
    </div>
  );
}
