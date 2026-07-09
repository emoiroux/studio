'use client';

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
import { Bluetooth, Home, Shield, Star } from "lucide-react";
import { LucideIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import React from "react"; // Import React
import Link from 'next/link';

interface SidebarItemProps {
  label: string;
  icon: LucideIcon;
  href: string;
}

const SidebarItem = ({ label, icon, href }: SidebarItemProps) => (
  <SidebarMenuItem>
    <Link href={href} className="flex items-center gap-2 p-2 rounded-md hover:bg-accent hover:text-accent-foreground">
      {React.createElement(icon)}
      <span>{label}</span>
    </Link>
  </SidebarMenuItem>
);

export default function HomePage() {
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
          <SidebarSeparator />
          <SidebarGroup>
            <SidebarGroupLabel>Devices</SidebarGroupLabel>
            <SidebarMenu>
              <SidebarItem label="Contrôle BLE" icon={Bluetooth} href="/ble" />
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
