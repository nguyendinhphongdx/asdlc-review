import { Router } from "express";
import { requireAdmin } from "../auth";
import { findOrder } from "./order-repository";

export const orderRoutes = Router();

orderRoutes.get("/orders/:id", requireAdmin, async (req, res) => {
  const order = await findOrder(req.params.id);
  if (!order) return res.status(404).json({ error: "not_found" });
  return res.json(order);
});
