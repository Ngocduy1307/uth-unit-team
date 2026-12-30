package vn.unit.affordability.dossier.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ReopenDossierRequest {

    @NotBlank(message = "reason is required")
    @Size(max = 500)
    private String reason;

    private Long expectedVersion;
}
