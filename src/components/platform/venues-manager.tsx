"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  Building2,
  CalendarDays,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  createVenueAction,
  deleteVenueAction,
  updateVenueAction,
} from "@/actions/venues";

export interface VenueWithEventCount {
  id: number;
  name: string;
  address: string;
  capacity: number;
  amenities: string[];
  eventCount: number;
}

interface VenuesManagerProps {
  initialVenues: VenueWithEventCount[];
}

function parseAmenitiesInput(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, 20);
}

export function VenuesManager({ initialVenues }: VenuesManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Create form state
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [capacity, setCapacity] = useState<number>(100);
  const [amenitiesText, setAmenitiesText] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  // Edit modal / inline panel state
  const [editingVenue, setEditingVenue] = useState<VenueWithEventCount | null>(
    null,
  );
  const [editName, setEditName] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editCapacity, setEditCapacity] = useState<number>(100);
  const [editAmenitiesText, setEditAmenitiesText] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const [deletingId, setDeletingId] = useState<number | null>(null);

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCreateError(null);

    startTransition(async () => {
      try {
        const res = await createVenueAction({
          name: name.trim(),
          address: address.trim(),
          capacity: Number(capacity),
          amenities: parseAmenitiesInput(amenitiesText),
        });

        if (res.ok) {
          toast.success(`Venue "${res.venue.name}" added.`);
          setName("");
          setAddress("");
          setCapacity(100);
          setAmenitiesText("");
          router.refresh();
        } else {
          setCreateError(res.error);
          toast.error(res.error);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to create venue.";
        setCreateError(msg);
        toast.error(msg);
      }
    });
  };

  const openEdit = (venue: VenueWithEventCount) => {
    setEditingVenue(venue);
    setEditName(venue.name);
    setEditAddress(venue.address);
    setEditCapacity(venue.capacity);
    setEditAmenitiesText(venue.amenities.join(", "));
    setEditError(null);
  };

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingVenue) return;
    setEditError(null);

    startTransition(async () => {
      try {
        const res = await updateVenueAction({
          venueId: editingVenue.id,
          name: editName.trim(),
          address: editAddress.trim(),
          capacity: Number(editCapacity),
          amenities: parseAmenitiesInput(editAmenitiesText),
        });

        if (res.ok) {
          toast.success(`Updated "${res.venue.name}".`);
          setEditingVenue(null);
          router.refresh();
        } else {
          setEditError(res.error);
          toast.error(res.error);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to update venue.";
        setEditError(msg);
        toast.error(msg);
      }
    });
  };

  const handleDelete = (venue: VenueWithEventCount) => {
    setDeletingId(venue.id);
    startTransition(async () => {
      try {
        const res = await deleteVenueAction({ venueId: venue.id });
        if (res.ok) {
          toast.success(`Deleted "${venue.name}".`);
          if (editingVenue?.id === venue.id) {
            setEditingVenue(null);
          }
          router.refresh();
        } else {
          toast.error(res.error);
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to delete venue.",
        );
      } finally {
        setDeletingId(null);
      }
    });
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">
            Reusable Venues Manager
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure venue capacities and amenities. Deterministic guardrails
            use these capacities and booking windows to block overbooking and
            date collisions.
          </p>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 tabular-nums">
          {initialVenues.length} venue{initialVenues.length === 1 ? "" : "s"}{" "}
          configured
        </span>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-12">
        {/* Create Venue Form */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs lg:col-span-4">
          <div className="mb-4 flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Plus className="h-4 w-4" />
            </span>
            <h2 className="text-base font-bold text-slate-950">
              Add New Venue
            </h2>
          </div>

          <form onSubmit={handleCreate} className="space-y-4">
            <div>
              <label
                htmlFor="venue-name"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                Venue Name
              </label>
              <input
                id="venue-name"
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={name}
                disabled={isPending}
                onChange={(e) => setName(e.target.value)}
                placeholder="Main Innovation Auditorium"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="venue-address"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                Address / Campus Wing
              </label>
              <input
                id="venue-address"
                type="text"
                required
                minLength={3}
                maxLength={240}
                value={address}
                disabled={isPending}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Block A, Tech Park Campus, Bengaluru"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="venue-capacity"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                Max Seat Capacity
              </label>
              <input
                id="venue-capacity"
                type="number"
                required
                min={1}
                max={100000}
                value={capacity}
                disabled={isPending}
                onChange={(e) => setCapacity(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="venue-amenities"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
              >
                Amenities{" "}
                <span className="font-normal text-slate-400">
                  (comma-separated)
                </span>
              </label>
              <input
                id="venue-amenities"
                type="text"
                value={amenitiesText}
                disabled={isPending}
                onChange={(e) => setAmenitiesText(e.target.value)}
                placeholder="4K Projector, Fiber Wi-Fi, Wireless Mics"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-950 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            {createError ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                {createError}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={isPending}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              {isPending && !editingVenue && deletingId === null ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Saving Venue...</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  <span>Create Venue</span>
                </>
              )}
            </button>
          </form>
        </section>

        {/* Venues List & Edit Panel */}
        <section className="space-y-4 lg:col-span-8">
          {editingVenue ? (
            <div className="rounded-2xl border-2 border-blue-200 bg-blue-50/40 p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-950">
                  Edit Venue: {editingVenue.name}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingVenue(null)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                  aria-label="Cancel editing"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={handleUpdate} className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="edit-venue-name"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Name
                  </label>
                  <input
                    id="edit-venue-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-venue-capacity"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Capacity
                  </label>
                  <input
                    id="edit-venue-capacity"
                    type="number"
                    required
                    min={1}
                    max={100000}
                    value={editCapacity}
                    onChange={(e) => setEditCapacity(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 tabular-nums focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label
                    htmlFor="edit-venue-address"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Address
                  </label>
                  <input
                    id="edit-venue-address"
                    type="text"
                    required
                    minLength={3}
                    maxLength={240}
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label
                    htmlFor="edit-venue-amenities"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Amenities (comma-separated)
                  </label>
                  <input
                    id="edit-venue-amenities"
                    type="text"
                    value={editAmenitiesText}
                    onChange={(e) => setEditAmenitiesText(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {editError ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 sm:col-span-2"
                  >
                    {editError}
                  </div>
                ) : null}

                <div className="flex items-center justify-end gap-2 sm:col-span-2">
                  <button
                    type="button"
                    onClick={() => setEditingVenue(null)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isPending}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    <span>Save Changes</span>
                  </button>
                </div>
              </form>
            </div>
          ) : null}

          {initialVenues.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <Building2 className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-900">
                No venues yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Add your first room, auditorium, or studio on the left.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {initialVenues.map((venue) => {
                const isDeleting = deletingId === venue.id;
                return (
                  <article
                    key={venue.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-bold text-slate-950">
                          {venue.name}
                        </h3>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800 tabular-nums">
                          <Users className="h-3 w-3 text-slate-500" />
                          {venue.capacity}
                        </span>
                      </div>

                      <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-600">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>{venue.address}</span>
                      </p>

                      {venue.amenities.length > 0 ? (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {venue.amenities.map((amenity, idx) => (
                            <span
                              key={`${venue.id}-am-${idx}`}
                              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                            >
                              {amenity}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-3 text-[11px] italic text-slate-400">
                          No amenities listed
                        </p>
                      )}
                    </div>

                    <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 tabular-nums">
                        <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                        {venue.eventCount} event
                        {venue.eventCount === 1 ? "" : "s"}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(venue)}
                          disabled={isPending}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(venue)}
                          disabled={isPending}
                          title={
                            venue.eventCount > 0
                              ? "Venues with scheduled events cannot be deleted"
                              : "Delete venue"
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        >
                          {isDeleting ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
