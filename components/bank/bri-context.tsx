"use client";
// Penanda organisasi Bank BRI untuk komponen di dalam BankFrame (menu dan detail nasabah memakai satu sumber yang sama).
import { createContext, useContext } from "react";
export const BriContext = createContext(false);
export const useBri = () => useContext(BriContext);
