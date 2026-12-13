import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { config } from './data';
import { httpsUrl } from './content';
import { getBusinessSettings } from './panelSettings';
import type { BusinessSettings } from './panelSettings';

const Profile = createContext<Omit<BusinessSettings, 'revision'>>(config);

export function BusinessProfile({ children }: { children: ReactNode }) {
  const [details, setDetails] = useState<Omit<BusinessSettings, 'revision'>>(config);
  useEffect(() => {
    let current = true;
    getBusinessSettings().then(value => { if (current && value) setDetails(value); }).catch(() => {});
    return () => { current = false; };
  }, []);
  return <Profile.Provider value={details}>{children}</Profile.Provider>;
}

export function useBusinessProfile() {
  const details = useContext(Profile);
  return {
    ...details,
    mapsUrl: httpsUrl(details.maps)?.href,
    instagramUrl: httpsUrl(details.instagram)?.href,
    whatsappUrl: /^[1-9]\d{7,14}$/.test(details.whatsapp) ? `https://wa.me/${details.whatsapp}` : undefined,
    phoneUrl: /^\+[1-9]\d{7,14}$/.test(details.phone) ? `tel:${details.phone}` : undefined,
  };
}
