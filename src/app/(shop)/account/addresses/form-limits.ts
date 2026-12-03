import "server-only";

import {
  ADDRESS_LINE_MAX_LENGTH,
  BUILDING_MAX_LENGTH,
  PREFECTURES,
  RECIPIENT_NAME_MAX_LENGTH,
} from "@/modules/account";

import type { AddressFormLimits } from "./address-form";

// フォームに渡す、都道府県と長さの上限。
export const addressFormLimits: AddressFormLimits = {
  prefectures: PREFECTURES,
  recipientNameMaxLength: RECIPIENT_NAME_MAX_LENGTH,
  addressLineMaxLength: ADDRESS_LINE_MAX_LENGTH,
  buildingMaxLength: BUILDING_MAX_LENGTH,
};
