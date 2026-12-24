/** The page each role lands on: after sign-in, and when it opens a page it has no access to. It must be one the role can open. */
export function homeRoute(role?: string, offNetwork?: boolean): string {
  // Away from the branch Wi-Fi only the schedule and leave are open. A Customer Screen has neither.
  if (offNetwork && role !== 'Customer Screen') return '/my-portal';
  switch (role) {
    case 'Waiter':           return '/waiter';
    case 'Floor Manager':    return '/table-layout';
    case 'Kitchen Staff':    return '/kitchens';
    case 'Kitchen Manager':  return '/kitchens';
    case 'Cashier':          return '/pos';
    case 'Delivery Manager': return '/delivery';
    case 'Store Manager':    return '/warehouses';
    case 'Accountant':       return '/sales';
    case 'Rider':            return '/rider-portal';
    case 'Customer Screen':  return '/customer-display';
    default:                 return '/';
  }
}
