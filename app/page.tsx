import type { Metadata } from "next";
import Simulator from "./simulator";

export const metadata: Metadata = {
  title: "FluxLab — Magnetic Sensor Simulator",
  description: "Interactive multi-magnet Hall-effect and TMR sensor simulation powered by Magpylib.",
};

export default function Home() {
  return <Simulator />;
}
