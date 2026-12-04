import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title:"SubnetLab | Plan. Allocate. Understand.", description:"Calculate IPv4 subnets, allocate VLSM blocks, manage addresses, and practice networking." };
const themeBootstrap = `try{const theme=localStorage.getItem("subnetlab-theme");if(theme==="dark"||theme==="light"||theme==="system"){document.documentElement.dataset.theme=theme;}}catch{}`;
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:themeBootstrap}} /></head><body>{children}</body></html>; }
