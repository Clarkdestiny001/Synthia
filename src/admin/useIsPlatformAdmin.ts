import { useEffect, useState } from "react";
import { adminRepository } from "./admin.repository";

export type AdminAccess = "checking" | "yes" | "no";

/**
 * Asks the database whether the signed in person is a platform administrator.
 * The answer only decides what is shown. The data itself is protected by the database, so a wrong answer here
 * would still show nothing.
 */
export function useIsPlatformAdmin(userId: string | undefined): AdminAccess {
  const [access, setAccess] = useState<AdminAccess>("checking");
  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      setAccess("no");
      return;
    }
    setAccess("checking");
    adminRepository
      .isPlatformAdmin()
      .then((isAdmin) => !cancelled && setAccess(isAdmin ? "yes" : "no"))
      .catch(() => !cancelled && setAccess("no"));
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return access;
}
