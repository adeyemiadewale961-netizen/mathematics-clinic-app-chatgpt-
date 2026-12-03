import { createFileRoute } from "@tanstack/react-router";
import { ClinicRoot } from "@/components/clinic/app";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <ClinicRoot />;
}
