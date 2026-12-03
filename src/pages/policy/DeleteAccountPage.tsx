import PolicyPageLayout from "../../components/policy/PolicyPageLayout";
import { isIOS, isNativeApp } from "../../lib/storage/utils/capacitorDetection";
import {
  DeleteAccountPolicyDocument,
  type DeleteAccountPolicyVariant,
} from "./DeleteAccountPolicyDocument";

export {
  DeleteAccountPolicyDocument,
  type DeleteAccountPolicyVariant,
} from "./DeleteAccountPolicyDocument";

export default function DeleteAccountPage() {
  const variant: DeleteAccountPolicyVariant =
    __ECHOTOO_IOS_BUILD__ || (isNativeApp() && isIOS()) ? "ios" : "web";
  return (
    <PolicyPageLayout>
      <DeleteAccountPolicyDocument variant={variant} />
    </PolicyPageLayout>
  );
}
