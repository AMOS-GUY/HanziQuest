/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useReactTable, getCoreRowModel, flexRender, ColumnDef } from "@tanstack/react-table";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { motion } from "framer-motion";

export function AdminClient({ recent, content }: { recent: any[], content: any[] }) {
    const chartData = recent.map((item: any) => ({
        name: item.label,
        value: parseInt(item.value) || 0
    }));

    const columns: ColumnDef<any>[] = [
        { accessorKey: "label", header: "Metric" },
        { accessorKey: "value", header: "Value" },
    ];

    const table = useReactTable({
        data: content,
        columns,
        getCoreRowModel: getCoreRowModel(),
    });

    return (
        <div className="flex flex-col gap-8 w-full">
            {chartData.length > 0 && (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
                    <Card className="border-border bg-surface">
                        <CardHeader>
                            <CardTitle className="text-foreground">Last 7 Days Activity</CardTitle>
                            <CardDescription>Aggregate counts only. No individual learner data is shown here.</CardDescription>
                        </CardHeader>
                        <CardContent className="h-[300px] w-full min-h-[300px]">
                            <ResponsiveContainer width="100%" height={300} >
                                <LineChart data={chartData}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#e4dccb" />
                                    <XAxis dataKey="name" stroke="#4f6662" />
                                    <YAxis stroke="#4f6662" />
                                    <Tooltip contentStyle={{ backgroundColor: "#ffffff", borderRadius: "8px" }} />
                                    <Line type="monotone" dataKey="value" stroke="#087f70" strokeWidth={3} activeDot={{ r: 8 }} />
                                </LineChart>
                            </ResponsiveContainer>
                        </CardContent>
                    </Card>
                </motion.div>
            )}

            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.2 }}>
                <Card className="border-border bg-surface">
                    <CardHeader>
                        <CardTitle className="text-foreground">Content and Accounts</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left">
                                <thead className="text-xs text-muted-foreground uppercase bg-surface-muted">
                                    {table.getHeaderGroups().map((headerGroup) => (
                                        <tr key={headerGroup.id}>
                                            {headerGroup.headers.map((header) => (
                                                <th key={header.id} className="px-6 py-3">
                                                    {flexRender(header.column.columnDef.header, header.getContext())}
                                                </th>
                                            ))}
                                        </tr>
                                    ))}
                                </thead>
                                <tbody>
                                    {table.getRowModel().rows.map((row) => (
                                        <tr key={row.id} className="border-b border-border hover:bg-surface-muted/50 transition-colors">
                                            {row.getVisibleCells().map((cell) => (
                                                <td key={cell.id} className="px-6 py-4 text-foreground">
                                                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </CardContent>
                </Card>
            </motion.div>
        </div>
    );
}