import { BroadcastSkeleton } from "@/components/MotionPrimitives";

export default function Loading() {
  return (
    <div className="mx-auto min-h-screen max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div className="broadcast-card p-6">
        <div className="mb-4 h-6 w-52 rounded-lg bg-[#EEF2F7]" />
        <BroadcastSkeleton rows={3} />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="broadcast-card p-6 lg:col-span-7">
          <BroadcastSkeleton rows={4} />
        </div>
        <div className="broadcast-card p-6 lg:col-span-5">
          <BroadcastSkeleton rows={4} />
        </div>
      </div>
    </div>
  );
}
