import { useAuthStore } from "@/store/zustand";
import axios, { AxiosResponse } from "axios";

const isServer = typeof window === "undefined";
let API_BASE_URL = "";
if (isServer) {
  API_BASE_URL =
    process.env.NEXT_PUBLIC_API_SERVER_URL ||
    `http://localhost:${process.env.NEXT_PUBLIC_DIRECT_API_PORT}/api`;
} else {
  const { protocol, hostname } = window.location;

  const isLocal =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname.startsWith("192.168.") ||
    hostname.startsWith("10.") ||
    hostname.startsWith("172.");

  if (isLocal) {
    // Direct/internal access
    API_BASE_URL = `${protocol}//${hostname}:${process.env.NEXT_PUBLIC_DIRECT_API_PORT}/api`;
  } else {
    // Domain/nginx access
    API_BASE_URL = process.env.NEXT_PUBLIC_API_BROWSER_URL;
  }
}
const publicApi = API_BASE_URL;
const privateApi = `${API_BASE_URL}/auth`;

axios.interceptors.response.use(
  (response) => response,
  (error) => {
    if (
      (error.response?.status === 400 ||
        error.response?.status === 401 ||
        error.response?.status === 403) &&
      error.response?.data?.code === "LICENSE_EXPIRED"
    ) {
      useAuthStore.getState().logout();

      window.location.href = "/login";
    }

    return Promise.reject(error);
  },
);

const getCookieArray = (cookie: string) => {
  if (!cookie) return [];
  const cookieArray: {
    name: string;
    value: string;
  }[] = cookie?.split(";").map((cookie) => {
    const [name, value] = cookie.trim().split("=");
    return {
      name: name,
      value: value,
    };
  });
  return cookieArray;
};

//////
////////Auth ApiCalls
//////
const login = async ({
  moh_number,
  password,
}: {
  moh_number: string;
  password: string;
}) => {
  return await axios.post(
    publicApi + "/login",
    {
      moh_number,
      password,
    },
    {
      withCredentials: true,
    },
  );
};

const logout = async () => {
  return await axios.post(publicApi + "/logout", {}, { withCredentials: true });
};

const sendRegistrationCode = async (data: {
  moh_number: string;
  phone_number: string;
  email: string;
  description: string;
  first_name: string;
  last_name: string;
}) => {
  return await axios.post(publicApi + "/register/send-code", data, {
    withCredentials: true,
  });
};

const verifyRegistrationCode = async (data: {
  moh_number: string;
  phone_number: string;
  email: string;
  description: string;
  first_name: string;
  last_name: string;
  code: string;
  longitude?: string;
  latitude?: string;
  region?: string;
  address?: string;
}) => {
  return await axios.post(publicApi + "/register/verify-code", data, {
    withCredentials: true,
  });
};

const createPassword = async (data: { token: string; password: string }) => {
  return await axios.post(publicApi + "/create-password", data, {
    withCredentials: true,
  });
};

const validateAuth = async (cookie?: string) => {
  return await axios.get(privateApi + "/validate", {
    withCredentials: true,
    headers: {
      Cookie: cookie || "",
    },
  });
};

// const register = async ({
//   email,
//   password,
//   first_name,
//   last_name,
//   phone_number,
// }: {
//   email: string;
//   password: string;
//   first_name: string;
//   last_name: string;
//   phone_number: string;
// }) => {
//   return await axios.post(publicApi + "/register", {
//     email,
//     password,
//     first_name,
//     last_name,
//     phone_number,
//   });
// };

// const sendVerify = async (email: string): Promise<any> => {
//   return await axios.post(publicApi + "/send_verify_email", {
//     email,
//   });
// };

const getUserDetails = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + "/user_details", {
    withCredentials: true,
  });
};

const updateUserDetails = async ({
  first_name,
  last_name,
  phone_number,
  address,
}: {
  first_name: string;
  last_name: string;
  phone_number: string;
  address: string;
}): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/update_user_detail`,
    {
      first_name,
      last_name,
      phone_number,
      address,
    },
    { withCredentials: true },
  );
};

const changePassword = async (
  old_password: string,
  new_password: string,
  confirmed_password: string,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + "/change_password",
    {
      old_password,
      new_password,
      confirmed_password,
    },
    { withCredentials: true },
  );
};

const requestPasswordReset = async (moh_number: string) =>
  axios.post(
    publicApi + "/password/forgot",
    { moh_number },
    { withCredentials: true },
  );

const verifyPasswordResetCode = async (moh_number: string, code: string) =>
  axios.post(
    publicApi + "/password/verify-code",
    { moh_number, code },
    { withCredentials: true },
  );

const resetPassword = async (
  reset_token: string,
  new_password: string,
  confirm_password: string,
) =>
  axios.post(
    publicApi + "/password/reset",
    { reset_token, new_password, confirm_password },
    { withCredentials: true },
  );

const getCompanyStatus = async (): Promise<AxiosResponse> => {
  return await axios.get(publicApi + "/companies/status", {
    withCredentials: true,
  });
};

const getCompanies = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + "/companies/get_companies", {
    withCredentials: true,
  });
};

const switchCompany = async (
  company_id_to_switch_to: string,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + "/companies/switch_company",
    { company_id_to_switch_to: company_id_to_switch_to },
    {
      withCredentials: true,
    },
  );
};

//////
////////Products ApiCalls
//////
const getProducts = async (
  filters: {
    skip?: number;
    take?: number;
    category_code?: string[];
    sub_category_code?: string;
    sort_by?: string;
    sort_direction?: string;
    min_price?: number;
    max_price?: number;
    onSale?: boolean;
    search?: string;
    onPromotionOnly?: boolean;
    containExpiryDealProducts?: boolean;
  },
  cookie?: string,
): Promise<AxiosResponse> => {
  const params = new URLSearchParams();

  params.append("skip", filters.skip.toString());
  params.append("take", filters.take ? filters.take.toString() : "10");

  const url = `/get_products?${params.toString()}`;

  return await axios.post(
    privateApi + url,
    {
      category_code: filters.category_code,
      sub_category_code: filters.sub_category_code,
      sort_by: filters.sort_by,
      sort_direction: filters.sort_direction,
      min_price: filters.min_price,
      max_price: filters.max_price,
      show_only_best_deals: filters.onSale,
      search: filters.search,
      onPromotionOnly: filters.onPromotionOnly,
      containExpiryDealProducts: filters.containExpiryDealProducts,
    },
    {
      withCredentials: true,
      headers: {
        Cookie: cookie || "",
      },
    },
  );
};

const getProduct = async (
  item_code: string,
  cookie?: string,
  isExpiryDealProduct?: boolean,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/get_product/${item_code}`,
    {
      isExpiryDealProduct: isExpiryDealProduct || false,
    },
    {
      headers: {
        Cookie: cookie || "",
      },
      withCredentials: true,
    },
  );
};

const getBrands = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_brands`, {
    withCredentials: true,
  });
};

//////
////////CartAndFav ApiCalls
//////
const getCartItems = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_cart_items`, {
    withCredentials: true,
  });
};

const addToCart = async (
  item_code: string,
  barcode: string,
  quantity: number,
  isExpiryDeal?: boolean,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/add_to_cart`,
    {
      item_code: item_code,
      barcode: barcode,
      quantity: quantity,
      isExpiryDeal: isExpiryDeal || false,
    },
    { withCredentials: true },
  );
};

const removeFromCart = async (
  item_code: string,
  isExpiryDeal?: boolean,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/remove_from_cart`,
    {
      item_code: item_code,
      isExpiryDeal: isExpiryDeal || false,
    },
    { withCredentials: true },
  );
};

const updateCartItem = async (
  item_code: string,
  quantity: number,
  isExpiryDeal?: boolean,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/update_cart_item`,
    {
      item_code: item_code,
      quantity: quantity,
      isExpiryDeal: isExpiryDeal || false,
    },
    { withCredentials: true },
  );
};

const getFavoriteItems = async ({
  skip,
  take,
}: {
  skip: number;
  take: number;
}): Promise<AxiosResponse> => {
  const params = new URLSearchParams();

  // if (filters.category_code)
  //   params.append("category_code", filters.category_code);
  // if (filters.sub_category_code)
  //   params.append("sub_category_code", filters.sub_category_code);
  params.append("skip", skip.toString());
  params.append("take", take ? take.toString() : "10");
  return await axios.get(
    privateApi + `/get_favorite_items?${params.toString()}`,
    {
      withCredentials: true,
    },
  );
};

const addToFavorite = async (item_code: string): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/add_to_favorite`,
    {
      item_code: item_code,
    },
    { withCredentials: true },
  );
};

const removeFromFavorite = async (
  item_code: string,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/remove_from_favorite`,
    {
      item_code: item_code,
    },
    { withCredentials: true },
  );
};

//////
////////Other ApiCalls
//////
const getDashboardData = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + "/dashboard_data", {
    withCredentials: true,
  });
};

const getItemStock = async (item_code: string): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_item_stock/${item_code}`, {
    withCredentials: true,
  });
};

const getExpiryItemStock = async (
  item_code: string,
): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_expiry_item_stock/${item_code}`, {
    withCredentials: true,
  });
};

//////
////////Promotions ApiCalls
//////
const getPromotions = async (cookie?: string): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/promotions`, {
    withCredentials: true,
    headers: {
      Cookie: cookie || "",
    },
  });
};

const getProductPromotion = async (
  item_code: string,
): Promise<AxiosResponse> => {
  return await axios.get(
    privateApi + `/get_product_promotions?item_code=${item_code}`,
    {
      withCredentials: true,
    },
  );
};

const getShoppingCartPromotions = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_shopping_cart_promotions`, {
    withCredentials: true,
  });
};

//////
////////Orders ApiCalls
//////
const placeOrder = async (): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/place_order`,
    {},
    { withCredentials: true },
  );
};

const getOrders = async (search?: string): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_orders`, {
    withCredentials: true,
    params: {
      search: search,
    },
  });
};

const getOrder = async (order_id: string): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_order`, {
    params: {
      order_id,
    },
    withCredentials: true,
  });
};

const getOrderDetails = async (order_id: string): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_order_details`, {
    params: {
      order_id,
    },
    withCredentials: true,
  });
};

const getOpenInvoices = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_open_invoices`, {
    withCredentials: true,
  });
};

const getSalesOrder = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_sales_invoices`, {
    withCredentials: true,
  });
};

const getInvoiceDetails = async (
  invoice_no: string,
): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/get_invoice_details`, {
    params: {
      invoice_no: invoice_no,
    },
    withCredentials: true,
  });
};

//////
////////Surveys ApiCalls
//////
const getSurveys = async () => {
  return await axios.get(privateApi + "/survey/get_surveys", {
    withCredentials: true,
  });
};
const getSurveyElements = async (survey_id: string) => {
  return await axios.get(privateApi + "/survey/get_survey_elements", {
    params: {
      survey_id,
    },
    withCredentials: true,
  });
};

const saveSurvey = async (survey: any) => {
  return await axios.post(privateApi + "/survey/save_survey_answer", survey, {
    withCredentials: true,
  });
};

//////
////////Complaints ApiCalls
//////
const getUserComplaints = async () => {
  return await axios.get(privateApi + "/complaint/get-user-complaints", {
    withCredentials: true,
  });
};

const getComplaints = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/complaint/get-complaint-types`, {
    withCredentials: true,
  });
};

const getComplaintElements = async (complaint_id: string): Promise<any> => {
  return await axios.get(privateApi + `/complaint/get-complaint-elements`, {
    params: {
      complaint_id,
    },
    withCredentials: true,
  });
};

const saveComplaint = async (complaint: any) => {
  return await axios.post(
    privateApi + "/complaint/save_complaint_answer",
    complaint,
    {
      withCredentials: true,
    },
  );
};

const sendContactEmail = async (data: {
  message: string;
  companyEmail: string;
}): Promise<AxiosResponse> => {
  return await axios.post(`${privateApi}/complaint/send_contact_email`, data, {
    withCredentials: true,
  });
};

//////
////////Children ApiCalls
//////
const createChild = async ({
  password,
  first_name,
  last_name,
  phone_number,
}: {
  password: string;
  first_name: string;
  last_name: string;
  phone_number: string;
}): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/child/create`,
    {
      password,
      first_name,
      last_name,
      phone_number,
    },
    { withCredentials: true },
  );
};
// child_id,
// password,
// first_name,
// last_name,
// phone_number,

const editChild = async ({
  child_id,
  password,
  first_name,
  last_name,
  phone_number,
}: {
  child_id: number;
  password: string;
  first_name: string;
  last_name: string;
  phone_number: string;
}): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/child/edit`,
    {
      child_id,
      password,
      first_name,
      last_name,
      phone_number,
    },
    { withCredentials: true },
  );
};

const getChildren = async (search?: string): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/child`, {
    withCredentials: true,
    params: {
      search,
    },
  });
};

const disableChild = async (child_id: number): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/child/disable`,
    {
      child_id,
    },
    { withCredentials: true },
  );
};
const enableChild = async (child_id: number): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/child/enable`,
    {
      child_id,
    },
    { withCredentials: true },
  );
};
const deleteChild = async (child_id: number): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/child/delete`,
    {
      child_id,
    },
    { withCredentials: true },
  );
};
const getAllChildPermissions = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/child/all_permissions`, {
    withCredentials: true,
  });
};
const updateChildPermissions = async ({
  child_id,
  permissionsIds,
}: {
  child_id: number;
  permissionsIds: number[];
}): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/child/update_permissions`,
    {
      child_id,
      permissionsIds,
    },
    { withCredentials: true },
  );
};

//////
////////Users ApiCalls
//////
const getUsers = async (
  page: number = 1,
  pageSize: number = 10,
  search: string = "",
): Promise<AxiosResponse> => {
  const params = new URLSearchParams();
  params.append("page", page.toString());
  params.append("pageSize", pageSize.toString());
  if (search) params.append("search", search);

  return await axios.get(privateApi + `/users?${params.toString()}`, {
    withCredentials: true,
  });
};

const getUserById = async (id: number): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/users/${id}`, {
    withCredentials: true,
  });
};

const createUser = async (userData: {
  code?: string;
  first_name: string;
  last_name?: string;
  description?: string;
  password: string;
  type?: number;
  phone?: string;
  balance?: number;
  country?: string;
  is_verified?: boolean;
  is_blocked?: boolean;
  is_active?: boolean;
  parent_id?: number;
  sequence?: number;
  role?: string;
}): Promise<AxiosResponse> => {
  return await axios.post(privateApi + `/users`, userData, {
    withCredentials: true,
  });
};

const updateUser = async (
  id: number,
  userData: {
    first_name?: string;
    last_name?: string;
    description?: string;
    password?: string;
    type?: number;
    phone?: string;
    balance?: number;
    country?: string;
    is_verified?: boolean;
    is_blocked?: boolean;
    is_active?: boolean;
    parent_id?: number;
    sequence?: number;
    role?: string;
  },
): Promise<AxiosResponse> => {
  return await axios.put(privateApi + `/users/${id}`, userData, {
    withCredentials: true,
  });
};

const toggleUserStatus = async (id: number): Promise<AxiosResponse> => {
  return await axios.patch(
    privateApi + `/users/${id}/toggle-status`,
    {},
    {
      withCredentials: true,
    },
  );
};

const getUserPermissions = async (userId: number): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/users/${userId}/permissions`, {
    withCredentials: true,
  });
};

const getAllPermissions = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/users/permissions/all`, {
    withCredentials: true,
  });
};

const updateUserPermissions = async (
  userId: number,
  permissionIds: number[],
): Promise<AxiosResponse> => {
  return await axios.put(
    privateApi + `/users/${userId}/permissions`,
    { permissionIds },
    { withCredentials: true },
  );
};

//////
////////Stock ApiCalls
//////
const getItemAlternatives = async (
  item_code: string,
  cookie?: string,
): Promise<AxiosResponse> => {
  return await axios.get(
    privateApi + `/restockAndAlt/${item_code}/alternatives`,
    {
      headers: {
        Cookie: cookie || "",
      },
      withCredentials: true,
    },
  );
};

const updateItemAlternatives = async (
  item_code: string,
  alternatives: { alternative_item_code: string; priority: number }[],
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/restockAndAlt/${item_code}/alternatives`,
    {
      alternatives: alternatives,
    },
    { withCredentials: true },
  );
};

const getRestockConfig = async (item_code: string): Promise<AxiosResponse> => {
  return await axios.get(
    privateApi + `/restockAndAlt/${item_code}/restock-config`,
    {
      withCredentials: true,
    },
  );
};

const updateRestockConfig = async (
  item_code: string,
  min_stock: number,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/restockAndAlt/${item_code}/restock-config`,
    {
      min_stock: min_stock,
    },
    { withCredentials: true },
  );
};

const restockItem = async (
  item_code: string,
  current_stock: number,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/restockAndAlt/${item_code}/restock`,
    {
      current_stock: current_stock,
    },
    { withCredentials: true },
  );
};

//////
////////ExpiryDeal ApiCalls
//////
const getExpiryDeal = async (item_code: string): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/expiryDeal/${item_code}`, {
    withCredentials: true,
  });
};

const updateExpiryDeal = async (
  item_code: string,
  expiry_threshold_months: number,
  discount_percentage: number,
): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/expiryDeal/${item_code}`,
    {
      expiry_threshold_months,
      discount_percentage,
    },
    { withCredentials: true },
  );
};

//////
////////Fidelity ApiCalls
//////
const getFidelityPoints = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/fidelity/getPoints`, {
    withCredentials: true,
  });
};

const getFidelityGifts = async (
  skip = 0,
  take = 20,
): Promise<AxiosResponse> => {
  return await axios.get(
    privateApi + `/fidelity/getGifts?skip=${skip}&take=${take}`,
    {
      withCredentials: true,
    },
  );
};

const getMilestoneRewards = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + `/fidelity/getMilestoneRewards`, {
    withCredentials: true,
  });
};

const redeemGift = async (giftId: string): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + `/fidelity/redeemGift`,
    {
      giftId,
    },
    { withCredentials: true },
  );
};

//////
////////AI ApiCalls
//////
const getAISuggestedProducts = async (): Promise<AxiosResponse> => {
  return await axios.get(`${privateApi}/ai/suggested-products`, {
    withCredentials: true,
  });
};

//////
////////Return ApiCalls
//////
const getReturnableInvoices = async (): Promise<AxiosResponse> => {
  return await axios.get(privateApi + "/returns/get_returnable_invoices", {
    withCredentials: true,
  });
};

const getPurchasedItems = async (
  transactionHeaderId: number,
  cookie?: string,
): Promise<AxiosResponse> => {
  return await axios.get(
    privateApi +
      `/returns/get_purchased_items?transaction_header_id=${transactionHeaderId}`,
    {
      withCredentials: true,
      headers: {
        Cookie: cookie || "",
      },
    },
  );
};

const createReturnRequest = async ({
  invoice_transaction_header_id,
  reason,
  items,
}: {
  invoice_transaction_header_id: number;
  reason: string;
  items: {
    item_code: string;
    quantity: number;
  }[];
}): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + "/returns/create_return_request",
    {
      invoice_transaction_header_id,
      reason,
      items,
    },
    {
      withCredentials: true,
    },
  );
};

const getReturnRequests = async (
  page = 1,
  pageSize = 20,
): Promise<AxiosResponse> => {
  return await axios.get(privateApi + "/returns/get_return_requests", {
    withCredentials: true,
    params: {
      page,
      page_size: pageSize,
    },
  });
};

const approveOrRejectReturnRequest = async ({
  transaction_header_id,
  approved,
}: {
  transaction_header_id: number;
  approved: boolean;
}): Promise<AxiosResponse> => {
  return await axios.post(
    privateApi + "/returns/approve_or_reject",
    {
      transaction_header_id,
      approved,
    },
    {
      withCredentials: true,
    },
  );
};

//////
////////Collection ApiCalls
//////
const getPendingOpenInvoices = async (
  take = 20,
  skip = 0,
  search = "",
): Promise<AxiosResponse> => {
  return await axios.get(`${privateApi}/collection/get_pending_open_invoices`, {
    params: {
      take,
      skip,
      search,
    },
    withCredentials: true,
  });
};

const getCreditNotes = async (): Promise<AxiosResponse> => {
  return await axios.get(`${privateApi}/collection/get_credit_notes`, {
    withCredentials: true,
  });
};

const fifoPreview = async (data: {
  payments: {
    amount: number;
    currency: string;
  }[];
  creditNotes: {
    open_invoice_id: number;
    amount?: number;
  }[];
}): Promise<AxiosResponse> => {
  return axios.post(`${privateApi}/collection/fifo_preview`, data, {
    withCredentials: true,
  });
};

const manualPreview = async (data: {
  invoices: {
    open_invoice_id: number;
    payments: { amount: number; currency: string }[];
  }[];
  creditNotes: {
    open_invoice_id: number;
    amount?: number;
  }[];
}): Promise<AxiosResponse> => {
  return await axios.post(`${privateApi}/collection/manual_preview`, data, {
    withCredentials: true,
  });
};

const getCurrencies = async (): Promise<AxiosResponse> => {
  return await axios.get(`${privateApi}/collection/currencies`, {
    withCredentials: true,
  });
};

const createCollectionBatch = (body: any): Promise<AxiosResponse> =>
  axios.post(`${privateApi}/collection/batch`, body, { withCredentials: true });

const getCollectionBatch = (id: string): Promise<AxiosResponse> =>
  axios.get(`${privateApi}/collection/batch/${id}`, { withCredentials: true });

const getOpenCollectionBatches = (): Promise<AxiosResponse> =>
  axios.get(`${privateApi}/collection/batch/open`, { withCredentials: true });

const payCollectionBatchLeg = (
  id: string,
  code: string,
): Promise<AxiosResponse> =>
  axios.post(
    `${privateApi}/collection/batch/${id}/pay`,
    { code },
    { withCredentials: true },
  );

const discardCollectionBatch = (id: string): Promise<AxiosResponse> =>
  axios.post(
    `${privateApi}/collection/batch/${id}/discard`,
    {},
    { withCredentials: true },
  );

const getCollectionIntent = async (
  id: string | number,
): Promise<AxiosResponse> => {
  return axios.get(`${privateApi}/collection/intent/${id}`, {
    withCredentials: true,
  });
};

//////
////////ACTIVATION ApiCalls
//////
const getLicensedCompanies = async (): Promise<AxiosResponse> => {
  return await axios.get(`${publicApi}/license/companies`);
};

export {
  publicApi,
  privateApi,
  //Auth
  login,
  logout,
  sendRegistrationCode,
  verifyRegistrationCode,
  createPassword,
  requestPasswordReset,
  verifyPasswordResetCode,
  resetPassword,
  validateAuth,
  changePassword,
  getUserDetails,
  updateUserDetails,
  getCompanyStatus,
  getCompanies,
  switchCompany,
  //Products
  getProducts,
  getProduct,
  getBrands,
  //CartAndFav
  getCartItems,
  addToCart,
  removeFromCart,
  updateCartItem,
  getFavoriteItems,
  addToFavorite,
  removeFromFavorite,
  //Other
  getDashboardData,
  getItemStock,
  getExpiryItemStock,
  //Promotions
  getPromotions,
  getProductPromotion,
  getShoppingCartPromotions,
  //Orders
  placeOrder,
  getOrders,
  getOrder,
  getOrderDetails,
  getOpenInvoices,
  getSalesOrder,
  getInvoiceDetails,
  //Surveys
  getSurveys,
  getSurveyElements,
  saveSurvey,
  //Complaints
  getUserComplaints,
  getComplaints,
  getComplaintElements,
  saveComplaint,
  sendContactEmail,
  //Children
  // createChild,
  // editChild,
  // getChildren,
  // disableChild,
  // enableChild,
  // deleteChild,
  // getAllChildPermissions,
  // updateChildPermissions,
  //Users
  getUsers,
  getUserById,
  createUser,
  updateUser,
  toggleUserStatus,
  getUserPermissions,
  getAllPermissions,
  updateUserPermissions,
  //Stock
  getItemAlternatives,
  updateItemAlternatives,
  getRestockConfig,
  updateRestockConfig,
  restockItem,
  getCookieArray,
  //ExpiryDeal
  getExpiryDeal,
  updateExpiryDeal,
  //Fidelity
  getFidelityPoints,
  getFidelityGifts,
  getMilestoneRewards,
  redeemGift,
  //AI
  getAISuggestedProducts,
  //Return
  getReturnableInvoices,
  getPurchasedItems,
  createReturnRequest,
  getReturnRequests,
  approveOrRejectReturnRequest,
  //Collection
  getPendingOpenInvoices,
  getCreditNotes,
  fifoPreview,
  manualPreview,
  getCurrencies,
  createCollectionBatch,
  getCollectionBatch,
  getOpenCollectionBatches,
  payCollectionBatchLeg,
  discardCollectionBatch,
  getCollectionIntent,
  //Activation
  getLicensedCompanies,
};
