import { checkout, verifyPayment } from '../controllers/razorpay.js';
import express from 'express';
const router = express.Router();
import {
  addOrderItems,
  getMyOrders,
  getOrderById,
  updateOrderToDelivered,
  getOrders,
} from '../controllers/orderController.js';
import { protect, admin } from '../middleware/authMiddleware.js';

router.route('/').post(protect, addOrderItems).get(protect, admin, getOrders);
router.route('/mine').get(protect, getMyOrders);
router.route('/:id').get(protect, getOrderById);
router.post('/:id/razorpay', protect, checkout);
router.put('/:id/pay', protect, verifyPayment);
router.route('/:id/deliver').put(protect, admin, updateOrderToDelivered);

export default router;
