"use client";

import type { FinanceRecord, FinanceType } from "@/lib/types";
import { DATE_TYPE_LABELS, DATE_TYPES } from "@/lib/types";

interface RecordDetailsFieldsProps {
  type: FinanceType;
  /** Existing record when editing; omit when adding. */
  record?: FinanceRecord;
  /** Prefix for input ids, unique per form instance. */
  idPrefix: string;
}

/**
 * Booking-detail inputs for one record type, shared by the Add and Edit
 * record modals. Every field is optional — the finance figures stay the
 * required part of the form.
 *
 *   Ticket:          PNR, ticket no, sector, airline
 *   Umrah:           passengers, package, transport, hotels, dates
 *   Umrah + Ticket:  passenger, PNR, sector, airline, passengers,
 *                    package, hotels, dates
 *   Tour:            country, total passengers, adult/child/infant
 */
export default function RecordDetailsFields({
  type,
  record,
  idPrefix,
}: RecordDetailsFieldsProps) {
  const text = (key: keyof FinanceRecord) =>
    record && typeof record[key] === "string" ? (record[key] as string) : "";
  const count = (key: "adults" | "children" | "infants" | "total_passengers") =>
    record?.[key] == null ? "" : String(record[key]);

  const passengerCounts = (
    <div className="form-row-3">
      <div className="field">
        <label htmlFor={`${idPrefix}-adults`}>Adult</label>
        <input
          id={`${idPrefix}-adults`}
          name="adults"
          type="number"
          min="0"
          step="1"
          defaultValue={count("adults")}
          placeholder="0"
        />
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-children`}>Child</label>
        <input
          id={`${idPrefix}-children`}
          name="children"
          type="number"
          min="0"
          step="1"
          defaultValue={count("children")}
          placeholder="0"
        />
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-infants`}>Infant</label>
        <input
          id={`${idPrefix}-infants`}
          name="infants"
          type="number"
          min="0"
          step="1"
          defaultValue={count("infants")}
          placeholder="0"
        />
      </div>
    </div>
  );

  const hotels = (
    <div className="form-row">
      <div className="field">
        <label htmlFor={`${idPrefix}-makkah`}>Makkah hotel name</label>
        <input
          id={`${idPrefix}-makkah`}
          name="makkah_hotel"
          type="text"
          defaultValue={text("makkah_hotel")}
          placeholder="Hotel name"
        />
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-madina`}>Madina hotel name</label>
        <input
          id={`${idPrefix}-madina`}
          name="madina_hotel"
          type="text"
          defaultValue={text("madina_hotel")}
          placeholder="Hotel name"
        />
      </div>
    </div>
  );

  const dateType = (
    <div className="field">
      <label htmlFor={`${idPrefix}-date-type`}>Date fix or return date</label>
      <select
        id={`${idPrefix}-date-type`}
        name="date_type"
        defaultValue={record?.date_type ?? ""}
      >
        <option value="">Not set</option>
        {DATE_TYPES.map((d) => (
          <option key={d} value={d}>
            {DATE_TYPE_LABELS[d]}
          </option>
        ))}
      </select>
    </div>
  );

  if (type === "ticket") {
    return (
      <>
        <div className="form-row">
          <div className="field">
            <label htmlFor={`${idPrefix}-pnr`}>PNR No</label>
            <input
              id={`${idPrefix}-pnr`}
              name="pnr_no"
              type="text"
              defaultValue={text("pnr_no")}
              placeholder="e.g. ABC123"
            />
          </div>
          <div className="field">
            <label htmlFor={`${idPrefix}-ticket-no`}>Ticket No</label>
            <input
              id={`${idPrefix}-ticket-no`}
              name="ticket_no"
              type="text"
              defaultValue={text("ticket_no")}
              placeholder="Ticket number"
            />
          </div>
        </div>
        <div className="form-row">
          <div className="field">
            <label htmlFor={`${idPrefix}-sector`}>Sector</label>
            <input
              id={`${idPrefix}-sector`}
              name="sector"
              type="text"
              defaultValue={text("sector")}
              placeholder="e.g. LHE-JED"
            />
          </div>
          <div className="field">
            <label htmlFor={`${idPrefix}-airline`}>Airline</label>
            <input
              id={`${idPrefix}-airline`}
              name="airline"
              type="text"
              defaultValue={text("airline")}
              placeholder="Airline name"
            />
          </div>
        </div>
      </>
    );
  }

  if (type === "umrah") {
    return (
      <>
        {passengerCounts}
        <div className="form-row">
          <div className="field">
            <label htmlFor={`${idPrefix}-duration`}>Package duration</label>
            <input
              id={`${idPrefix}-duration`}
              name="package_duration"
              type="text"
              defaultValue={text("package_duration")}
              placeholder="e.g. 21 days"
            />
          </div>
          <div className="field">
            <label htmlFor={`${idPrefix}-transport`}>Transport</label>
            <input
              id={`${idPrefix}-transport`}
              name="transport"
              type="text"
              defaultValue={text("transport")}
              placeholder="e.g. Bus"
            />
          </div>
        </div>
        {hotels}
        {dateType}
        <div className="form-row">
          <div className="field">
            <label htmlFor={`${idPrefix}-travel-date`}>Travel date</label>
            <input
              id={`${idPrefix}-travel-date`}
              name="travel_date"
              type="date"
              defaultValue={text("travel_date")}
            />
          </div>
          <div className="field">
            <label htmlFor={`${idPrefix}-flight-date`}>Flight date</label>
            <input
              id={`${idPrefix}-flight-date`}
              name="flight_date"
              type="date"
              defaultValue={text("flight_date")}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-return-date`}>Flight return date</label>
          <input
            id={`${idPrefix}-return-date`}
            name="return_date"
            type="date"
            defaultValue={text("return_date")}
          />
        </div>
      </>
    );
  }

  if (type === "combined") {
    return (
      <>
        <div className="field">
          <label htmlFor={`${idPrefix}-passenger`}>Passenger name</label>
          <input
            id={`${idPrefix}-passenger`}
            name="passenger_name"
            type="text"
            defaultValue={text("passenger_name")}
            placeholder="Passenger full name"
          />
        </div>
        {passengerCounts}
        <div className="form-row">
          <div className="field">
            <label htmlFor={`${idPrefix}-pnr`}>PNR number</label>
            <input
              id={`${idPrefix}-pnr`}
              name="pnr_no"
              type="text"
              defaultValue={text("pnr_no")}
              placeholder="e.g. ABC123"
            />
          </div>
          <div className="field">
            <label htmlFor={`${idPrefix}-sector`}>Sector</label>
            <input
              id={`${idPrefix}-sector`}
              name="sector"
              type="text"
              defaultValue={text("sector")}
              placeholder="e.g. LHE-JED"
            />
          </div>
        </div>
        <div className="form-row">
          <div className="field">
            <label htmlFor={`${idPrefix}-airline`}>Airline</label>
            <input
              id={`${idPrefix}-airline`}
              name="airline"
              type="text"
              defaultValue={text("airline")}
              placeholder="Airline name"
            />
          </div>
          <div className="field">
            <label htmlFor={`${idPrefix}-duration`}>Package duration</label>
            <input
              id={`${idPrefix}-duration`}
              name="package_duration"
              type="text"
              defaultValue={text("package_duration")}
              placeholder="e.g. 21 days"
            />
          </div>
        </div>
        {hotels}
        {dateType}
        <div className="form-row">
          <div className="field">
            <label htmlFor={`${idPrefix}-travel-date`}>Travel date</label>
            <input
              id={`${idPrefix}-travel-date`}
              name="travel_date"
              type="date"
              defaultValue={text("travel_date")}
            />
          </div>
          <div className="field">
            <label htmlFor={`${idPrefix}-return-date`}>Return date</label>
            <input
              id={`${idPrefix}-return-date`}
              name="return_date"
              type="date"
              defaultValue={text("return_date")}
            />
          </div>
        </div>
      </>
    );
  }

  // tour
  return (
    <>
      <div className="form-row">
        <div className="field">
          <label htmlFor={`${idPrefix}-country`}>Country</label>
          <input
            id={`${idPrefix}-country`}
            name="country"
            type="text"
            defaultValue={text("country")}
            placeholder="e.g. Turkey"
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-total-passengers`}>
            Total passengers
          </label>
          <input
            id={`${idPrefix}-total-passengers`}
            name="total_passengers"
            type="number"
            min="0"
            step="1"
            defaultValue={count("total_passengers")}
            placeholder="0"
          />
        </div>
      </div>
      {passengerCounts}
    </>
  );
}
