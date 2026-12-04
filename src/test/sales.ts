// Helper test Portal Sales: isian item opportunity lengkap (2026-12-02) dengan nilai bawaan yang bisa ditimpa.
export function salesItem(values: Record<string, unknown> = {}) {
  return {
    description: "Paket",
    category: "OTHER",
    licenseTerm: "",
    serviceProvider: "",
    hardwareType: "",
    sku: "",
    vendorId: "",
    quantity: 1,
    unitPrice: 1000,
    unitCost: "",
    paymentMode: "FULL",
    fullDueDate: "",
    installments: [],
    ...values,
  };
}
