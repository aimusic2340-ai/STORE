"use client"

import { useState, useEffect, useCallback } from "react"
import { collection, query, where, onSnapshot, orderBy, Timestamp } from "firebase/firestore"
import { db } from "@/lib/firebase"
import type { FirestoreOrder } from "@/components/order-popup-panel"

interface UseRealtimeOrdersReturn {
  pendingOrders: FirestoreOrder[]
  acceptedOrders: FirestoreOrder[]
  completedOrders: FirestoreOrder[]
  allOrders: FirestoreOrder[]
  todayOrders: FirestoreOrder[]
  pastOrders: FirestoreOrder[]
  isLoading: boolean
  error: string | null
  pendingOrderForPopup: FirestoreOrder | null
  dismissPopup: () => void
  handleStatusUpdate: (orderId: string, newStatus: string) => void
}

// Driver-related statuses - orders with these statuses should be treated as "completed" from store's perspective
const DRIVER_STATUSES = ["driver_assigned", "assigned", "searching", "picked_up", "delivered", "completed"]

// Helper to check if an order is in a "completed" state from the store's perspective
const isCompletedForStore = (status: string): boolean => {
  return status === "ready_for_pickup" || DRIVER_STATUSES.includes(status)
}

// Helper to check if an order should be visible to the store (not rejected)
const isVisibleToStore = (status: string): boolean => {
  return status !== "rejected"
}

export function useRealtimeOrders(storeId: string | null): UseRealtimeOrdersReturn {
  const [pendingOrders, setPendingOrders] = useState<FirestoreOrder[]>([])
  const [acceptedOrders, setAcceptedOrders] = useState<FirestoreOrder[]>([])
  const [completedOrders, setCompletedOrders] = useState<FirestoreOrder[]>([])
  const [allOrders, setAllOrders] = useState<FirestoreOrder[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pendingOrderForPopup, setPendingOrderForPopup] = useState<FirestoreOrder | null>(null)
  const [dismissedOrderIds, setDismissedOrderIds] = useState<Set<string>>(new Set())

  // Convert Firestore timestamp to Date
  const convertTimestamp = (timestamp: unknown): Date => {
    if (timestamp instanceof Timestamp) {
      return timestamp.toDate()
    }
    if (timestamp instanceof Date) {
      return timestamp
    }
    return new Date()
  }

  // Filter today's orders
  const getTodayOrders = useCallback((orders: FirestoreOrder[]): FirestoreOrder[] => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return orders.filter(order => {
      const orderDate = new Date(order.createdAt)
      orderDate.setHours(0, 0, 0, 0)
      return orderDate.getTime() === today.getTime()
    })
  }, [])

  // Filter past orders (last 14 days, completed from store's perspective)
  // Includes ready_for_pickup and all driver-related statuses
  const getPastOrders = useCallback((orders: FirestoreOrder[]): FirestoreOrder[] => {
    const fourteenDaysAgo = new Date()
    fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14)
    fourteenDaysAgo.setHours(0, 0, 0, 0)
    
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    return orders.filter(order => {
      const orderDate = new Date(order.createdAt)
      orderDate.setHours(0, 0, 0, 0)
      // Completed from store perspective = ready_for_pickup OR any driver status
      const isCompleted = isCompletedForStore(order.status)
      const isWithin14Days = orderDate >= fourteenDaysAgo && orderDate < today
      return isCompleted && isWithin14Days
    })
  }, [])

  // Dismiss popup handler
  const dismissPopup = useCallback(() => {
    if (pendingOrderForPopup) {
      setDismissedOrderIds(prev => new Set([...prev, pendingOrderForPopup.id]))
    }
    setPendingOrderForPopup(null)
  }, [pendingOrderForPopup])

  // Handle status update from popup
  const handleStatusUpdate = useCallback((orderId: string, newStatus: string) => {
    // Update local state immediately for instant UI feedback
    if (newStatus === "accepted") {
      // Move from pending to accepted - panel stays open to show "Ready for pickup" button
      const order = pendingOrders.find(o => o.id === orderId)
      setPendingOrders(prev => prev.filter(o => o.id !== orderId))
      if (order) {
        setAcceptedOrders(prev => [...prev, { ...order, status: "accepted" as const }])
        // Update the popup order to reflect accepted status (panel stays visible)
        setPendingOrderForPopup({ ...order, status: "accepted" as const })
      }
      // Add to dismissed so it doesn't trigger a new popup if it appears in pending again
      setDismissedOrderIds(prev => new Set([...prev, orderId]))
    } else if (newStatus === "rejected" || newStatus === "ready_for_pickup") {
      // Order is complete - close the panel
      setPendingOrders(prev => prev.filter(o => o.id !== orderId))
      setAcceptedOrders(prev => prev.filter(o => o.id !== orderId))
      // Add to dismissed and clear popup
      setDismissedOrderIds(prev => new Set([...prev, orderId]))
      setPendingOrderForPopup(null)
    }
  }, [pendingOrders])

  useEffect(() => {
    if (!storeId) {
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    setError(null)

    // Query for ALL orders including driver-related statuses
    // Store is responsible for: pending, accepted, ready_for_pickup
    // Driver statuses (driver_assigned, searching, picked_up, delivered, completed) 
    // should NOT cause orders to disappear - they remain visible as "completed" from store perspective
    // We query without status filter and handle filtering in the client
    const ordersQuery = query(
      collection(db, "orders"),
      where("storeId", "==", storeId),
      orderBy("createdAt", "desc")
    )

    // Set up real-time listener
    const unsubscribe = onSnapshot(
      ordersQuery,
      (snapshot) => {
        const orders: FirestoreOrder[] = snapshot.docs.map((doc) => {
          const data = doc.data()
          return {
            id: doc.id,
            orderId: data.orderId || doc.id.slice(-5).toUpperCase(),
            userName: data.userName || "Customer",
            destinationAddress: data.destinationAddress || "",
            items: data.items || [],
            subtotal: data.subtotal || 0,
            deliveryFee: data.deliveryFee || 0,
            total: data.total || 0,
            status: data.status,
            storeId: data.storeId,
            createdAt: convertTimestamp(data.createdAt),
          }
        })

        // Filter out rejected orders for store visibility
        const visibleOrders = orders.filter(o => isVisibleToStore(o.status))
        
        const pending = visibleOrders.filter(o => o.status === "pending")
        const accepted = visibleOrders.filter(o => o.status === "accepted")
        // Completed includes ready_for_pickup AND all driver-related statuses
        // This ensures orders don't disappear when status changes to driver_assigned, etc.
        const completed = visibleOrders.filter(o => isCompletedForStore(o.status))
        
        // Update state - allOrders only includes visible orders (not rejected)
        setPendingOrders(pending)
        setAcceptedOrders(accepted)
        setCompletedOrders(completed)
        setAllOrders(visibleOrders)
        setIsLoading(false)
      },
      (err) => {
        console.error("Error listening to orders:", err)
        setError(err.message)
        setIsLoading(false)
      }
    )

    return () => unsubscribe()
  }, [storeId])

  // Separate effect to handle popup triggering based on pending orders
  useEffect(() => {
    // Find the first pending order that hasn't been dismissed
    const nextOrder = pendingOrders.find(o => !dismissedOrderIds.has(o.id))
    
    // If there's a pending order that's not dismissed and we're not showing any popup
    if (nextOrder && !pendingOrderForPopup) {
      setPendingOrderForPopup(nextOrder)
    }
  }, [pendingOrders, dismissedOrderIds, pendingOrderForPopup])

  // Compute derived values
  const todayOrders = getTodayOrders(allOrders)
  const pastOrders = getPastOrders(allOrders)

  return {
    pendingOrders,
    acceptedOrders,
    completedOrders,
    allOrders,
    todayOrders,
    pastOrders,
    isLoading,
    error,
    pendingOrderForPopup,
    dismissPopup,
    handleStatusUpdate,
  }
}
