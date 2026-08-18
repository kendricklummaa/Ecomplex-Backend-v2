// backend/models/emailTemplate.js
const mongoose = require('mongoose');

const emailTemplateSchema = new mongoose.Schema({
 type: { 
 type: String, 
 enum: ['orderReceived', 'orderConfirmation', 'delivered', 'completed'], 
 required: true 
 },
 subject: { type: String, required: true },
 html: { type: String, required: true },
 createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('EmailTemplate', emailTemplateSchema);


// frontend/src/pages/OrderDetailsPage.jsx
// import React, { useState, useEffect } from 'react';
// import { useParams, Link, useNavigate } from 'react-router-dom';
// import { motion } from 'framer-motion';
// import { toast } from 'sonner';
// import { Button } from '@/components/ui/button';
// import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
// import { Input } from '@/components/ui/input';
// import { Label } from '@/components/ui/label';
// import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
// import { Package, MapPin, Truck, CheckCircle } from 'lucide-react';
// import { getOrderById, verifyOrder } from '@/services/api/axioscalls';

// const OrderDetailsPage = () => {
//   const { id } = useParams();
//   const navigate = useNavigate();
//   const [order, setOrder] = useState(null);
//   const [loading, setLoading] = useState(true);
//   const [verificationCode, setVerificationCode] = useState('');
//   const [verifying, setVerifying] = useState(false);
//   const [showSuccessModal, setShowSuccessModal] = useState(false);

//   const formatNumber = (value) => Number(value || 0).toLocaleString('en-NG', { style: 'currency', currency: 'NGN' });
//   const formatDate = (date) => new Date(date).toLocaleDateString('en-NG', { month: 'short', day: 'numeric', year: 'numeric' });

//   useEffect(() => {
//     const fetchOrder = async () => {
//       try {
//         setLoading(true);
//         const data = await getOrderById(id);
//         setOrder(data);
//       } catch (error) {
//         toast.error(error.message);
//         navigate('/orders');
//       } finally {
//         setLoading(false);
//       }
//     };
//     fetchOrder();
//   }, [id, navigate]);

//   const handleVerify = async () => {
//     if (!verificationCode) {
//       toast.error('Please enter the verification code');
//       return;
//     }

//     setVerifying(true);
//     try {
//       await verifyOrder(id, verificationCode);
//       setOrder({ ...order, status: 'completed' }); // Update order status locally
//       setShowSuccessModal(true); // Show success modal
//     } catch (error) {
//       toast.error(error.message);
//     } finally {
//       setVerifying(false);
//     }
//   };

//   if (loading) {
//     return (
//       <div className="max-w-6xl mx-auto px-4 py-8">
//         <div className="animate-pulse space-y-4">
//           <div className="h-8 bg-gray-200 rounded w-1/3"></div>
//           <div className="h-64 bg-gray-200 rounded"></div>
//         </div>
//       </div>
//     );
//   }

//   if (!order) {
//     return (
//       <div className="max-w-md mx-auto mt-8 text-center">
//         <h1 className="text-2xl font-bold mb-4">Order Not Found</h1>
//         <Button asChild><Link to="/orders">Back to Orders</Link></Button>
//       </div>
//     );
//   }

//   return (
//     <motion.div className="max-w-4xl mx-auto px-4 py-8" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
//       <h1 className="text-3xl font-bold mb-8">Order #{order.orderId}</h1>

//       <div className="grid lg:grid-cols-2 gap-6 mb-8">
//         <Card>
//           <CardHeader>
//             <CardTitle className="flex items-center gap-2">
//               <Package className="w-5 h-5" />
//               Order Items
//             </CardTitle>
//           </CardHeader>
//           <CardContent className="space-y-2">
//             {order.items.map((item, i) => (
//               <div key={i} className="flex justify-between text-sm py-1">
//                 <span>{item.name || item.productId?.name || 'Unknown Item'} × {item.quantity} ({item.estDelivery || 'TBD'})</span>
//                 <span>{formatNumber(item.price * item.quantity)}</span>
//               </div>
//             ))}
//           </CardContent>
//         </Card>

//         <Card>
//           <CardHeader>
//             <CardTitle className="flex items-center gap-2">
//               <MapPin className="w-5 h-5" />
//               Delivery Details
//             </CardTitle>
//           </CardHeader>
//           <CardContent className="space-y-3">
//             {Object.entries(order.addresses || {}).map(([state, address]) => (
//               <div key={state} className="space-y-1">
//                 <div className="flex items-center gap-2 text-sm font-medium">
//                   <MapPin className="w-4 h-4" />
//                   {state}
//                 </div>
//                 <p className="text-sm text-gray-600 ml-6">{address}</p>
//               </div>
//             ))}
//             <div className="flex items-center gap-2 text-sm">
//               <Truck className="w-4 h-4" />
//               <span>Estimated Delivery: {order.items[0]?.estDelivery || 'TBD'}</span>
//             </div>
//             {order.tracking && (
//               <div className="flex items-center gap-2 text-sm">
//                 <span className="font-medium">Tracking:</span>
//                 <Link to="#" className="text-teal-600 hover:underline">
//                   {order.tracking}
//                 </Link>
//               </div>
//             )}
//           </CardContent>
//         </Card>
//       </div>

//       <Card>
//         <CardHeader>
//           <CardTitle>Order Summary</CardTitle>
//         </CardHeader>
//         <CardContent className="space-y-4">
//           <div className="flex justify-between text-sm">
//             <span>Subtotal ({order.items.length} items)</span>
//             <span>{formatNumber(order.total - order.deliveryFee - order.adminFee)}</span>
//           </div>
//           <div className="flex justify-between text-sm">
//             <span>Delivery Fee</span>
//             <span>{formatNumber(order.deliveryFee)}</span>
//           </div>
//           <div className="flex justify-between text-sm">
//             <span>Admin Fee</span>
//             <span>{formatNumber(order.adminFee)}</span>
//           </div>
//           <div className="flex justify-between font-bold text-lg">
//             <span>Total</span>
//             <span>{formatNumber(order.total)}</span>
//           </div>
//           <div className="text-sm text-gray-600">
//             Ordered on {formatDate(order.createdAt)}
//           </div>

//           {order.status === 'delivered' && (
//             <div className="pt-4 border-t">
//               <Label>Enter Verification Code</Label>
//               <div className="flex gap-2 mt-2">
//                 <Input
//                   value={verificationCode}
//                   onChange={(e) => setVerificationCode(e.target.value.toUpperCase())}
//                   placeholder="Enter 6-digit code"
//                   maxLength={6}
//                 />
//                 <Button onClick={handleVerify} disabled={verifying}>
//                   {verifying ? 'Verifying...' : 'Verify Delivery'}
//                 </Button>
//               </div>
//             </div>
//           )}
//         </CardContent>
//       </Card>

//       <div className="mt-6">
//         <Button variant="outline" asChild>
//           <Link to="/orders">Back to Orders</Link>
//         </Button>
//       </div>

//       <Dialog open={showSuccessModal} onOpenChange={() => setShowSuccessModal(false)}>
//         <DialogContent>
//           <DialogHeader>
//             <DialogTitle>Order Verified Successfully!</DialogTitle>
//           </DialogHeader>
//           <div className="space-y-4 text-center">
//             <CheckCircle className="w-16 h-16 text-green-600 mx-auto" />
//             <p>Order #{order.orderId} has been marked as completed.</p>
//           </div>
//           <DialogFooter>
//             <Button asChild>
//               <Link to="/orders">Back to Orders</Link>
//             </Button>
//           </DialogFooter>
//         </DialogContent>
//       </Dialog>
//     </motion.div>
//   );
// };

// export default OrderDetailsPage;