
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Home, LucideIcon, Shield, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface SidebarItemProps {
  label: string;
  icon: LucideIcon;
  href: string;
}

const SidebarItem = ({ label, icon, href }: SidebarItemProps) => (
  <SidebarMenuItem>
    <SidebarMenuButton href={href}>
      {icon}
      <span>{label}</span>
    </SidebarMenuButton>
  </SidebarMenuItem>
);

export default function Home() {
  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <h1 className="text-lg font-semibold">SecureAssess</h1>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Navigation</SidebarGroupLabel>
            <SidebarMenu>
              <SidebarItem label="Dashboard" icon={Home} href="/" />
            </SidebarMenu>
          </SidebarGroup>
          <SidebarSeparator />
          <SidebarGroup>
            <SidebarGroupLabel>Questionnaires</SidebarGroupLabel>
            <SidebarMenu>
              <SidebarItem label="New Questionnaire" icon={Star} href="/questionnaires/new" />
              <SidebarItem label="View Questionnaires" icon={Shield} href="/questionnaires" />
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <SidebarTrigger className="w-full">Toggle Sidebar</SidebarTrigger>
        </SidebarFooter>
      </Sidebar>
      <main className="flex flex-1 p-4">
        <Card className="w-full">
          <CardHeader>
            <CardTitle>Welcome to SecureAssess</CardTitle>
            <CardDescription>
              Manage your security questionnaires and risk assessments.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p>
              Use the sidebar to navigate between creating new questionnaires and viewing existing ones.
            </p>
          </CardContent>
        </Card>
      </main>
    </SidebarProvider>
  );
}
