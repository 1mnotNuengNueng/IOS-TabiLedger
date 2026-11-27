import React from 'react';
import {
  Award,
  Banknote,
  BedDouble,
  Briefcase,
  Building2,
  Coins,
  Compass,
  CreditCard,
  GraduationCap,
  HeartPulse,
  KeyRound,
  Landmark,
  MoreHorizontal,
  Plane,
  ShieldCheck,
  ShoppingBag,
  ShoppingBasket,
  Ticket,
  TrainFront,
  Utensils,
  Wallet,
  Wifi,
  Zap,
} from 'lucide-react';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Plane,
  ShieldCheck,
  KeyRound,
  Building2,
  Zap,
  Wifi,
  Ticket,
  Utensils,
  TrainFront,
  ShoppingBasket,
  GraduationCap,
  HeartPulse,
  Compass,
  BedDouble,
  ShoppingBag,
  MoreHorizontal,
  Award,
  Briefcase,
  Wallet,
  Banknote,
  Landmark,
  Coins,
  CreditCard,
};

export const CategoryIcon: React.FC<{
  name?: string;
  className?: string;
}> = ({ name, className = 'h-4 w-4' }) => {
  const Icon = (name && ICON_MAP[name]) || MoreHorizontal;
  return <Icon className={className} />;
};
