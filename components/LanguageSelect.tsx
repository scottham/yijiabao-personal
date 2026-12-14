import { language, useDesk, useText } from '@/lib/store'

export default function LanguageSelect({ inSettings = false }: { inSettings?: boolean }) {
  const lang = useDesk((s) => s.lang)
  const { t } = useText()
  // Settings commit with the rest of the form. The toolbar applies immediately.
  return (
    <select
      className="language-select"
      aria-label={t('langLegend')}
      title={t('langLegend')}
      {...(inSettings
        ? { name: 'lang', defaultValue: lang }
        : {
            id: 'languageSelect',
            value: lang,
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
              language(event.target.value === 'zh' ? 'zh' : 'en'),
          })}
    >
      <option lang="zh-CN" value="zh">
        中文
      </option>
      <option lang="en" value="en">
        English
      </option>
    </select>
  )
}
