package vn.unit.affordability.financial.explanation;

import lombok.Builder;
import lombok.Value;

import java.time.YearMonth;

/**
 * Structured blocking gap preventing a dossier from reaching formal calculation completion (KAN-417).
 */
@Value
@Builder
public class BlockedReasonItem {

    String domain;
    String code;
    YearMonth period;
    String description;
    String requiredAction;
}
