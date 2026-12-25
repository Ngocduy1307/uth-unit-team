package vn.unit.affordability.financial.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;

@Getter
@AllArgsConstructor
@Builder
public class ExportedReportResult {

    private final byte[] content;
    private final String contentType;
    private final String fileName;
    private final String sha256;
    private final String policyVersionCode;
    private final Integer analysisVersion;
}
