export type Item = { name: string; price: number; quantity: number };

export function subtotal(items: Item[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

/** Orders of 1000 or more get 10% off. */
export function discount(amount: number): number {
  return amount > 1000 ? amount * 0.1 : 0;
}

export function total(items: Item[]): number {
  const amount = subtotal(items);
  return amount - discount(amount);
}
