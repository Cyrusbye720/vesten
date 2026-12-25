import { useState } from 'react';
import { Icon } from './GimpArt';
import {
  PRESET_LIST,
  isValidHexColor,
  useTheme,
  type ThemeTokens,
} from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useI18n } from '../lib/i18n';

const COLOR_FIELDS: { key: keyof Omit<ThemeTokens, 'id' | 'name' | 'isDark'>; labelKey: string }[] = [
  { key: 'bg', labelKey: 'theme.colorBg' },
  { key: 'surface', labelKey: 'theme.colorSurface' },
  { key: 'elevated', labelKey: 'theme.colorElevated' },
  { key: 'border', labelKey: 'theme.colorBorder' },
  { key: 'ink', labelKey: 'theme.colorInk' },
  { key: 'inkMuted', labelKey: 'theme.colorInkMuted' },
  { key: 'accent', labelKey: 'theme.colorAccent' },
];

export function ThemeStudio() {
  const {
    preference,
    activeTheme,
    customThemes,
    backdrop,
    setPreference,
    setBackdrop,
    saveCustomTheme,
    deleteCustomTheme,
    duplicateTheme,
    importThemeJson,
    exportThemeJson,
  } = useTheme();
  const { toast } = useToast();
  const { t } = useI18n();

  const [editing, setEditing] = useState<ThemeTokens | null>(null);
  const [jsonBuffer, setJsonBuffer] = useState('');
  const [studioOpen, setStudioOpen] = useState(false);

  const startNew = () => {
    setEditing({
      ...activeTheme,
      id: `custom-${Date.now()}`,
      name: `${activeTheme.name} Custom`.slice(0, 40),
    });
    setStudioOpen(true);
  };

  const startEdit = (theme: ThemeTokens) => {
    setEditing({ ...theme });
    setStudioOpen(true);
  };

  const updateColor = (key: keyof Omit<ThemeTokens, 'id' | 'name' | 'isDark'>, value: string) => {
    setEditing((current) => (current ? { ...current, [key]: value } : current));
  };

  const saveDraft = () => {
    if (!editing) return;
    if (!editing.name.trim()) {
      toast('Enter a theme name.', 'error');
      return;
    }
    const keys: (keyof Omit<ThemeTokens, 'id' | 'name' | 'isDark'>)[] = [
      'bg',
      'surface',
      'elevated',
      'border',
      'ink',
      'inkMuted',
      'accent',
    ];
    if (!keys.every((key) => isValidHexColor(editing[key]))) {
      toast('Use valid 6-digit hex colors like #0F1115.', 'error');
      return;
    }
    try {
      saveCustomTheme({ ...editing, name: editing.name.trim() });
      toast(`Theme "${editing.name.trim()}" saved.`, 'success');
      setEditing(null);
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not save theme.', 'error');
    }
  };

  const handleExport = () => {
    const json = exportThemeJson(editing || activeTheme);
    setJsonBuffer(json);
    navigator.clipboard?.writeText(json).catch(() => undefined);
    toast(t('theme.exported'), 'success');
  };

  const handleImport = () => {
    try {
      const imported = importThemeJson(jsonBuffer);
      setEditing(imported);
      toast(`Imported "${imported.name}".`, 'success');
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Invalid theme JSON.', 'error');
    }
  };

  const preview = editing || activeTheme;

  return (
    <div className="theme-studio">
      <div className="theme-preset-grid" role="radiogroup" aria-label={t('theme.presets')}>
        <button
          type="button"
          role="radio"
          aria-checked={preference === 'system'}
          className={`theme-preset-card ${preference === 'system' ? 'is-active' : ''}`}
          onClick={() => setPreference('system')}
        >
          <span className="theme-swatch-strip">
            <i style={{ background: '#F5F4F0' }} />
            <i style={{ background: '#3B5BDB' }} />
            <i style={{ background: '#0F1115' }} />
            <i style={{ background: '#5C7CFA' }} />
          </span>
          <span className="theme-preset-meta">
            <strong>{t('theme.system')}</strong>
            <span>{t('theme.systemHint')}</span>
          </span>
          {preference === 'system' ? <Icon name="check" size={16} /> : null}
        </button>

        {PRESET_LIST.map((preset) => {
          const active = preference === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`theme-preset-card ${active ? 'is-active' : ''}`}
              onClick={() => setPreference(preset.id)}
            >
              <span className="theme-swatch-strip">
                <i style={{ background: preset.bg }} />
                <i style={{ background: preset.surface }} />
                <i style={{ background: preset.ink }} />
                <i style={{ background: preset.accent }} />
              </span>
              <span className="theme-preset-meta">
                <strong>{preset.name}</strong>
                <span>{preset.isDark ? t('theme.dark') : t('theme.light')}</span>
              </span>
              {active ? <Icon name="check" size={16} /> : null}
            </button>
          );
        })}

        {customThemes.map((custom) => {
          const active = preference === custom.id;
          return (
            <div key={custom.id} className={`theme-preset-card is-custom ${active ? 'is-active' : ''}`}>
              <button
                type="button"
                role="radio"
                aria-checked={active}
                className="theme-custom-select"
                onClick={() => setPreference(custom.id)}
              >
                <span className="theme-swatch-strip">
                  <i style={{ background: custom.bg }} />
                  <i style={{ background: custom.surface }} />
                  <i style={{ background: custom.ink }} />
                  <i style={{ background: custom.accent }} />
                </span>
                <span className="theme-preset-meta">
                  <strong>{custom.name}</strong>
                  <span>{t('theme.custom')}</span>
                </span>
              </button>
              <div className="theme-custom-actions">
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => startEdit(custom)} aria-label={`Edit ${custom.name}`}>
                  <Icon name="pencil" size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  onClick={() => {
                    const copy = duplicateTheme(custom);
                    setEditing(copy);
                    setStudioOpen(true);
                  }}
                  aria-label={`Duplicate ${custom.name}`}
                >
                  <Icon name="copy" size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  onClick={() => deleteCustomTheme(custom.id)}
                  aria-label={`Delete ${custom.name}`}
                >
                  <Icon name="trash" size={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="theme-backdrop-row">
        <div>
          <strong>{t('theme.backdrop')}</strong>
          <p className="muted-copy">{t('theme.backdropHint')}</p>
        </div>
        <div className="segmented segmented-sm" role="radiogroup" aria-label={t('theme.backdrop')}>
          <button
            type="button"
            role="radio"
            aria-checked={backdrop === 'scene'}
            className={backdrop === 'scene' ? 'is-active' : ''}
            onClick={() => setBackdrop('scene')}
          >
            {t('theme.backdropScene')}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={backdrop === 'grain'}
            className={backdrop === 'grain' ? 'is-active' : ''}
            onClick={() => setBackdrop('grain')}
          >
            {t('theme.backdropGrain')}
          </button>
        </div>
      </div>

      <div className="theme-studio-toolbar">
        <button type="button" className="btn btn-soft btn-sm" onClick={startNew}>
          <Icon name="plus" size={15} /> {t('theme.newCustom')}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            duplicateTheme(activeTheme);
            toast(t('theme.duplicated'), 'success');
          }}
        >
          <Icon name="copy" size={15} /> {t('theme.duplicateActive')}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStudioOpen((open) => !open)}>
          <Icon name={studioOpen ? 'chevron-down' : 'chevron-right'} size={15} /> {t('theme.studioTitle')}
        </button>
      </div>

      {studioOpen ? (
        <div className="theme-editor-panel">
          <div
            className="theme-live-preview"
            style={{
              background: preview.bg,
              borderColor: preview.border,
              color: preview.ink,
            }}
          >
            <div
              className="theme-preview-card"
              style={{
                background: preview.surface,
                borderColor: preview.border,
              }}
            >
              <div className="theme-preview-head">
                <span className="theme-preview-dot" style={{ background: preview.accent }} />
                <strong>{preview.name}</strong>
              </div>
              <p style={{ color: preview.inkMuted }}>{t('theme.previewSample')}</p>
              <div className="theme-preview-bar" style={{ background: preview.elevated, borderColor: preview.border }}>
                <span style={{ background: preview.accent, color: '#FFFFFF' }}>{t('theme.previewAction')}</span>
              </div>
            </div>
          </div>

          {editing ? (
            <div className="theme-editor-fields">
              <div className="field-row">
                <label className="field">
                  <span className="field-label">{t('theme.name')}</span>
                  <input
                    type="text"
                    value={editing.name}
                    onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                    maxLength={40}
                  />
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={editing.isDark}
                    onChange={(event) => setEditing({ ...editing, isDark: event.target.checked })}
                  />
                  <span>{t('theme.isDark')}</span>
                </label>
              </div>
              <div className="theme-color-grid">
                {COLOR_FIELDS.map(({ key, labelKey }) => (
                  <label key={key} className="theme-color-field">
                    <span className="field-label">{t(labelKey)}</span>
                    <div className="theme-color-input-row">
                      <input
                        type="color"
                        value={isValidHexColor(editing[key]) ? editing[key] : '#0F1115'}
                        onChange={(event) => updateColor(key, event.target.value.toUpperCase())}
                      />
                      <input
                        type="text"
                        value={editing[key]}
                        onChange={(event) => updateColor(key, event.target.value)}
                        maxLength={7}
                        spellCheck={false}
                      />
                    </div>
                  </label>
                ))}
              </div>
              <div className="settings-button-row">
                <button type="button" className="btn btn-primary btn-sm" onClick={saveDraft}>
                  <Icon name="save" size={15} /> {t('theme.save')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          ) : null}

          <div className="theme-json-box">
            <label className="field">
              <span className="field-label">{t('theme.jsonLabel')}</span>
              <textarea
                rows={4}
                value={jsonBuffer}
                onChange={(event) => setJsonBuffer(event.target.value)}
                placeholder='{"name":"Slate","isDark":true,"bg":"#0F1115",...}'
              />
            </label>
            <div className="settings-button-row">
              <button type="button" className="btn btn-soft btn-sm" onClick={handleExport}>
                <Icon name="copy" size={14} /> {t('theme.exportJson')}
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={handleImport} disabled={!jsonBuffer.trim()}>
                <Icon name="upload" size={14} /> {t('theme.importJson')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
