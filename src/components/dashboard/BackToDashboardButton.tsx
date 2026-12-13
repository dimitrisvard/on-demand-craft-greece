import { Button } from "@/components/ui/button"
import { ChevronLeft } from "lucide-react"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useInDashboardShell } from "./shell/DashboardShell"

/** Inside the dashboard shell the breadcrumb and the sidebar lead back, so the button is not drawn there. */
export function BackToDashboardButton() {
  const { t } = useTranslation()
  const inShell = useInDashboardShell()
  if (inShell) return null
  return (
    <Button variant="ghost" size="sm" asChild>
      <Link to="/dashboard">
        <ChevronLeft className="h-4 w-4 mr-1" />
        {t('dash_back_to_dashboard', 'Back to Dashboard')}
      </Link>
    </Button>
  )
}
