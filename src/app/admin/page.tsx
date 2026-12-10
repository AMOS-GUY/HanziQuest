import { AdminClient } from "./AdminClient";

export default function AdminPage() {
    const recent = [{ label: "Mon", value: "120" }, { label: "Tue", value: "150" }, { label: "Wed", value: "180" }, { label: "Thu", value: "90" }, { label: "Fri", value: "200" },];

    const content = [{ label: "Accounts", value: "250" }, { label: "Published lessons", value: "12" }, { label: "Characters", value: "500" },];

 return (
   <div className="p-8">
     <h1 className="text-3xl font-black mb-8">Admin Dashboard</h1>
     <AdminClient recent={recent} content={content} />
   </div>
 );

}