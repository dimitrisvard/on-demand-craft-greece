import { useTranslation } from "react-i18next"

/** Screen-reader name of the close button of dialogs and sheets, in the page language. */
export function CloseLabel() {
  const { t } = useTranslation()
  return <span className="sr-only">{t("mh_ui_close", "Close")}</span>
}
