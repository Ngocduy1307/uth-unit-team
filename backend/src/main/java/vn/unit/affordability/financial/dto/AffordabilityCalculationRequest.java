package vn.unit.affordability.financial.dto;

import vn.unit.affordability.financial.service.AffordabilityCalculationEngine;
import lombok.Builder;
import lombok.Value;

import java.time.LocalDate;
import java.util.List;

/**
 * Deterministic input contract for AffordabilityCalculationEngine (RFP ARC 05, B 03).
 */
@Value
@Builder
public class AffordabilityCalculationRequest {

    String dossierId;
    LocalDate analysisDate;
    String currency;
    Integer proposedTermMonths;
    PolicyParameters policy;
    List<MonthlyAffordabilityInput> monthlyInputs;
}
