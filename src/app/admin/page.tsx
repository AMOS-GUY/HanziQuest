import { AdminClient } from "./AdminClient";

export default function AdminOverviewPage() {
    // Hardcoded fake data to bypass the database
    const recent = [
        { label: "Active learners", value: "120" },
        { label: "New accounts", value: "15" },
        { label: "Exercise attempts", value: "450" },
        { label: "Lessons completed", value: "89" },
        { label: "Handwriting samples", value: "320" },
    ];

    const content = [
        { label: "Accounts", value: "250" },
        { label: "Published lessons", value: "12" },
        { label: "Draft lessons", value: "3" },
        { label: "Characters", value: "500" },
        { label: "Words", value: "1200" },
        { label: "Exercises", value: "3400" },
    ];

    return (
        <div className="flex flex-col gap-8 p-8">
            <div>
                <h1 className="text-3xl font-black text-foreground">Overview</h1>
                <p className="text-muted-foreground">HanziQuest Admin Dashboard</p >
            </div>

            <AdminClient recent={recent} content={content} />
        </div>
    );
}