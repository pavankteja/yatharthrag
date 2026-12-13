// Which roles may read each collection. Mirrors ROLE_COLLECTIONS in yatharthrag/retrieve.py (access policy, not a metric).
export const ROLE_ACCESS: Record<string, string[]> = {
  regulatory: ["staff", "compliance"],
  public: ["staff", "compliance", "customer"],
};
