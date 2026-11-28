"use client";
import { createClient, getIdentity } from "@spacefast/zero/client";
import type app from "../server/index";
const api = createClient<typeof app>();
export default function Probe() {
  const projects = api.useQuery("myProjects");
  const caps = api.useQuery("capabilities");
  const w = window as any;
  w.__api = {
    createProject: api.useMutation("createProject"), put: api.useMutation("putSnapshotChunks"), commit: api.useMutation("commitSnapshot"),
    fetch: api.useMutation("fetchSnapshot"), getIdentity,
  };
  return <pre id="state">{JSON.stringify({ projects, caps })}</pre>;
}
