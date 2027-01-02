package vn.unit.affordability.shared.shadow;

public final class ShadowContextHolder {

    private static final ThreadLocal<ShadowContext> CONTEXT = new ThreadLocal<>();

    private ShadowContextHolder() {
    }

    public static void set(ShadowContext context) {
        if (context == null) {
            CONTEXT.remove();
        } else {
            CONTEXT.set(context);
        }
    }

    public static ShadowContext get() {
        ShadowContext ctx = CONTEXT.get();
        return ctx != null ? ctx : ShadowContext.EMPTY;
    }

    public static void clear() {
        CONTEXT.remove();
    }

    public record ShadowContext(Boolean explicitShadowMode, String shadowTenantId, String bankId) {
        public static final ShadowContext EMPTY = new ShadowContext(null, null, null);

        public boolean isShadowMode() {
            return Boolean.TRUE.equals(explicitShadowMode);
        }
    }
}
