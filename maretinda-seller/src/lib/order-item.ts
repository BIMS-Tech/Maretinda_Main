// Any order line item shape with its fulfilment detail (admin or vendor)
type FulfillableItem = { quantity: number; detail: { fulfilled_quantity: number } }

export const getFulfillableQuantity = (item: FulfillableItem) => {
  return item.quantity - item.detail.fulfilled_quantity
}
