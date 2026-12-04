import { Outlet } from "react-router-dom"
import { SingleColumnPage } from "../../../components/layout/pages"
import { FlashSaleListTable } from "./components/flash-sale-list-table"
import { FeatureGate } from "../../../components/common/feature-gate"
import { SetupGate } from "../../../components/common/setup-gate"

export const FlashSaleList = () => {
  return (
    // The outlet sits inside the plan gate below, so the page doesn't add its own
    <SingleColumnPage
      hasOutlet={false}
      // Flash sales have no widget zone, so there is nothing to inject
      widgets={{ before: [], after: [] }}
    >
      <FeatureGate
        requiredPlans={["Growth", "Premium"]}
        featureName="Flash Sales"
        description="Flash Sales lets you create time-limited discounts to drive traffic and boost conversions."
      >
        <SetupGate feature="join flash sales">
          <FlashSaleListTable />
          <Outlet />
        </SetupGate>
      </FeatureGate>
    </SingleColumnPage>
  )
}
