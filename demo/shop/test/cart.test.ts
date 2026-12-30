import { expect, test } from "bun:test";
import { subtotal, total } from "../src/cart.ts";
import { formatPrice } from "../src/format.ts";

test("adds up the items", () => {
  expect(subtotal([{ name: "Pen", price: 20, quantity: 3 }, { name: "Book", price: 300, quantity: 1 }])).toBe(360);
});

test("an order below 1000 has no discount", () => {
  expect(total([{ name: "Book", price: 300, quantity: 3 }])).toBe(900);
});

test("an order of exactly 1000 gets 10% off", () => {
  expect(total([{ name: "Lamp", price: 1000, quantity: 1 }])).toBe(900);
});

test("formats a price", () => {
  expect(formatPrice(1234)).toBe("NT$1,234");
});
