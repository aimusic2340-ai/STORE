"use client"

import { useState, useEffect } from "react"
import { doc, onSnapshot } from "firebase/firestore"
import { db } from "@/lib/firebase"
import { Star, TrendingUp } from "lucide-react"

// Driver-related statuses - orders with these statuses should be treated as "completed" from store's perspective
const DRIVER_STATUSES = ["driver_assigned", "assigned", "searching", "picked_up", "delivered", "completed"]

// Helper to check if an order is in a "completed" state from the store's perspective
const isCompletedForStore = (status: string): boolean => {
  return status === "ready_for_pickup" || DRIVER_STATUSES.includes(status)
}

// Helper to check if an order is revenue-generating (accepted or completed)
const isRevenueGenerating = (status: string): boolean => {
  return status === "accepted" || isCompletedForStore(status)
}
import { WaterDroplets } from "@/components/water-droplets"
import type { StoreData } from "@/lib/store-data"
import type { FirestoreOrder } from "@/components/order-popup-panel"

interface DashboardPageProps {
  data: StoreData & { storeInfo?: { logo?: string } }
  realtimeOrders: FirestoreOrder[]
  storeId: string | null
  onToggleStatus: () => void
  onNavigate: (page: string) => void
}

export function DashboardPage({ 
  data, 
  realtimeOrders, 
  storeId,
  onToggleStatus, 
  onNavigate 
}: DashboardPageProps) {
  const logoUrl = data.storeInfo?.logo
  
  // Real-time rating state from Firestore store document
  const [rating, setRating] = useState<number>(data.customerRating || 0)
  const [reviewCount, setReviewCount] = useState<number>(data.totalReviews || 0)
  
  // Listen to store document for real-time rating updates
  useEffect(() => {
    if (!storeId) return
    
    const storeDocRef = doc(db, "stores", storeId)
    const unsubscribe = onSnapshot(
      storeDocRef,
      (docSnapshot) => {
        if (docSnapshot.exists()) {
          const storeData = docSnapshot.data()
          if (typeof storeData.rating === "number") {
            setRating(storeData.rating)
          }
          if (typeof storeData.reviewCount === "number") {
            setReviewCount(storeData.reviewCount)
          }
        }
      },
      (error) => {
        console.error("Error listening to store rating:", error)
      }
    )
    
    return () => unsubscribe()
  }, [storeId])

  // Calculate today's metrics from real-time orders
  // Orders Today = ALL orders for today (pending + accepted + completed including driver statuses)
  // Does NOT include rejected orders
  // Driver statuses (driver_assigned, searching, etc.) should NOT decrease the count
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  
  const todayOrders = realtimeOrders.filter(order => {
    const orderDate = new Date(order.createdAt)
    orderDate.setHours(0, 0, 0, 0)
    // Include all statuses except rejected - driver statuses are still visible
    return orderDate.getTime() === today.getTime() && order.status !== "rejected"
  })

  // Orders Today count - all non-rejected orders for today
  const ordersToday = todayOrders.length
  
  // Completed orders count (ready_for_pickup OR any driver status) for today
  // Driver statuses like driver_assigned, delivered, etc. are all "completed" from store perspective
  const todayCompletedOrders = todayOrders.filter(o => isCompletedForStore(o.status)).length
  
  // Pending orders count for today
  const todayPendingOrders = todayOrders.filter(o => o.status === "pending").length

  // Today's revenue - captured when order is accepted, persists through completion
  // Includes accepted + ready_for_pickup + all driver statuses (order still counts for revenue)
  const todayRevenueOrders = todayOrders.filter(o => isRevenueGenerating(o.status))
  const revenueToday = todayRevenueOrders.reduce((sum, o) => sum + o.total, 0)

  // Calculate weekly revenue (last 7 days) - includes all revenue-generating statuses
  const sevenDaysAgo = new Date()
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)
  sevenDaysAgo.setHours(0, 0, 0, 0)
  
  const weeklyRevenue = realtimeOrders
    .filter(o => {
      const orderDate = new Date(o.createdAt)
      return orderDate >= sevenDaysAgo && isRevenueGenerating(o.status)
    })
    .reduce((sum, o) => sum + o.total, 0)

  // Recent orders - show 5 most recent orders from Firestore 
  // Include pending, accepted, and completed (ready_for_pickup) - NOT rejected
  // Sort by createdAt descending to ensure most recent first
  const recentOrders = realtimeOrders
    .filter(o => o.status !== "rejected")
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5)

  // Format time
  const formatTime = (date: Date) => {
    return date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })
  }

  // Map status for display - driver statuses all show as "completed" for the store
  const getDisplayStatus = (status: string): "pending" | "accepted" | "completed" => {
    if (isCompletedForStore(status)) return "completed"
    if (status === "accepted") return "accepted"
    return "pending"
  }

  return (
    <div className="relative flex flex-col h-full overflow-hidden">
      {/* Background Image - fully visible */}
      <div
        className="absolute inset-0 z-0"
        style={{
          backgroundImage: logoUrl ? `url(${logoUrl})` : "url('/images/bike.png')",
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      />

      {/* Water Droplets Animation Layer */}
      <WaterDroplets />

      {/* Glass Header Panel */}
      <div 
        className="px-4 pt-5 pb-4 shrink-0 relative z-10"
        style={{
          backdropFilter: "blur(3px)",
          WebkitBackdropFilter: "blur(3px)",
          background: "rgba(255, 255, 255, 0.08)",
          borderBottom: "1px solid rgba(255, 255, 255, 0.2)",
        }}
      >
        {/* Store name + Revenue row */}
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-bold text-white drop-shadow-lg">{data.storeName || "Your Store"}</h1>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-sm text-white/80">Store Status</span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <button
                id="storeStatusToggle"
                onClick={onToggleStatus}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-300 ${data.storeStatus ? "bg-[#22c55e]" : "bg-white/30"
                  }`}
                role="switch"
                aria-checked={data.storeStatus}
                aria-label="Toggle store status"
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform duration-300 ${data.storeStatus ? "translate-x-6" : "translate-x-1"
                    }`}
                />
              </button>
              <span className={`text-sm font-medium flex items-center gap-1 ${data.storeStatus ? "text-[#22c55e]" : "text-red-400"}`}>
                <span className={`w-2 h-2 rounded-full ${data.storeStatus ? "bg-[#22c55e]" : "bg-red-400"}`} />
                {data.storeStatus ? "Open" : "Closed"}
              </span>
            </div>
          </div>
          <div 
            id="revenueTodayCard" 
            className="rounded-xl px-4 py-3 text-right"
            style={{
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              background: "rgba(255, 255, 255, 0.15)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
            }}
          >
            <p className="text-xs text-white/80">Store Revenue Today</p>
            <p className="text-xl font-bold text-white">ZMW {revenueToday.toLocaleString("en-US", { minimumFractionDigits: 2 })}</p>
            <div className="flex items-center justify-end gap-1 text-[#22c55e]">
              <TrendingUp className="w-3 h-3" />
              <span className="text-xs font-medium">Live</span>
            </div>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-3 mt-4">
          <div 
            id="ordersTodayCard" 
            className="rounded-xl p-3 transition-transform duration-200 active:scale-95"
            style={{
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              background: "rgba(255, 255, 255, 0.15)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
            }}
          >
            <p className="text-xs text-white/80">Orders Today</p>
            <p className="text-2xl font-bold text-white mt-1">{ordersToday}</p>
            <p className="text-[10px] text-white/60 mt-0.5">
              {todayCompletedOrders} Completed / {todayPendingOrders} Pending
            </p>
          </div>
          <div 
            id="pendingOrdersCard" 
            className="rounded-xl p-3 transition-transform duration-200 active:scale-95"
            style={{
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              background: "rgba(255, 255, 255, 0.15)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
            }}
          >
            <p className="text-xs text-white/80">Pending Orders</p>
            <p className="text-2xl font-bold text-[#f97316] mt-1">{todayPendingOrders}</p>
            <p className="text-[10px] text-white/60 mt-0.5">Action Needed</p>
          </div>
          <div 
            id="totalRevenueCard" 
            className="rounded-xl p-3 transition-transform duration-200 active:scale-95"
            style={{
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              background: "rgba(255, 255, 255, 0.15)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
            }}
          >
            <p className="text-xs text-white/80">Total Revenue</p>
            <p className="text-xl font-bold text-[#22c55e] mt-1">
              ZMW {weeklyRevenue.toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </p>
            <p className="text-[10px] text-white/60 mt-0.5">This Week</p>
          </div>
          <div 
            id="customerRatingCard" 
            className="rounded-xl p-3 transition-transform duration-200 active:scale-95"
            style={{
              backdropFilter: "blur(8px)",
              WebkitBackdropFilter: "blur(8px)",
              background: "rgba(255, 255, 255, 0.15)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
            }}
          >
            <p className="text-xs text-white/80">Customer Rating</p>
            <div className="flex items-center gap-1 mt-1">
              <span className="text-2xl font-bold text-white">{rating.toFixed(1)}</span>
              <div className="flex">
                <RatingStars rating={rating} />
              </div>
            </div>
            <p className="text-[10px] text-white/60 mt-0.5">
              {reviewCount} {reviewCount === 1 ? "Review" : "Reviews"}
            </p>
          </div>
        </div>

        {/* Recent Orders Header */}
        <div className="flex items-center justify-between mt-4 mb-2">
          <h2 className="text-base font-bold text-white drop-shadow-lg">Recent Orders</h2>
          <button
            id="viewAllOrdersButton"
            onClick={() => onNavigate("orders")}
            className="text-sm font-medium text-white/90 transition-colors duration-200 hover:text-white"
          >
            View All
          </button>
        </div>
      </div>

      {/* Scrollable Recent Orders */}
      <div 
        id="recentOrdersList" 
        className="flex-1 overflow-y-auto px-4 pb-2 scrollbar-hide relative z-10"
        style={{
          backdropFilter: "blur(3px)",
          WebkitBackdropFilter: "blur(3px)",
          background: "rgba(255, 255, 255, 0.08)",
        }}
      >
        <div className="flex flex-col gap-3 pt-3">
          {recentOrders.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-white/70 text-sm">No orders yet</p>
              <p className="text-white/50 text-xs mt-1">Orders will appear here when received</p>
            </div>
          ) : (
            recentOrders.map((order) => {
              // Get the first item's image for display
              const firstItemImage = order.items.length > 0 && order.items[0].image
                ? order.items[0].image
                : null

              return (
                <div
                  key={order.id}
                  className="rounded-xl p-3 flex items-center gap-3 transition-all duration-200 active:scale-[0.98]"
                  style={{
                    background: "rgba(255, 255, 255, 0.2)",
                    border: "1px solid rgba(255, 255, 255, 0.25)",
                  }}
                >
                  {/* Product image or order ID fallback */}
                  <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0">
                    {firstItemImage ? (
                      <img 
                        src={firstItemImage} 
                        alt={order.items[0]?.name || "Product"} 
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-primary/20 flex items-center justify-center">
                        <span className="text-primary font-bold text-xs">#{order.orderId.slice(-3)}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-white">{order.userName}</p>
                    <p className="text-xs text-white/70">{order.items.length} item(s)</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-white">
                      ZMW {order.total.toFixed(2)}
                    </p>
                    <p className="text-xs text-white/70">{formatTime(order.createdAt)}</p>
                  </div>
                  <StatusBadge status={getDisplayStatus(order.status)} />
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { bg: string; text: string; label: string }> = {
    pending: { bg: "bg-[#f97316]/15", text: "text-[#f97316]", label: "Pending" },
    accepted: { bg: "bg-[#22c55e]/15", text: "text-[#22c55e]", label: "Accepted" },
    completed: { bg: "bg-[#1a73e8]/15", text: "text-[#1a73e8]", label: "Completed" },
  }
  const c = config[status] || config.pending
  return (
    <span className={`${c.bg} ${c.text} text-[10px] font-semibold px-2 py-1 rounded-full whitespace-nowrap`}>
      {c.label}
    </span>
  )
}

// Rating stars component that shows filled/partial/empty stars based on rating
function RatingStars({ rating }: { rating: number }) {
  const stars = []
  const fullStars = Math.floor(rating)
  const hasPartialStar = rating % 1 >= 0.25 // Show partial if >= 0.25
  
  for (let i = 0; i < 5; i++) {
    if (i < fullStars) {
      // Full star
      stars.push(
        <Star key={i} className="w-4 h-4 fill-[#eab308] text-[#eab308]" />
      )
    } else if (i === fullStars && hasPartialStar) {
      // Partial star - show as filled if close enough, otherwise empty
      stars.push(
        <Star key={i} className="w-4 h-4 fill-[#eab308]/50 text-[#eab308]" />
      )
    } else {
      // Empty star
      stars.push(
        <Star key={i} className="w-4 h-4 fill-transparent text-[#eab308]/50" />
      )
    }
  }
  
  return <>{stars}</>
}
