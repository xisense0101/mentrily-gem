variable "TAG" {
  default = "latest"
}

variable "REGISTRY" {
  default = "registry.depot.dev/f48h9xj8dr"
}

group "default" {
  targets = ["api", "web", "proctoring-ws", "cyber-lab", "ai-gpu-lab"]
}

target "api" {
  context    = "."
  dockerfile = "apps/api/Dockerfile"
  platforms  = ["linux/amd64", "linux/arm64"]
  tags       = ["${REGISTRY}/api:${TAG}"]
}

target "web" {
  context    = "."
  dockerfile = "apps/web/Dockerfile"
  platforms  = ["linux/amd64", "linux/arm64"]
  tags       = ["${REGISTRY}/web:${TAG}"]
}

target "proctoring-ws" {
  context    = "services/proctoring-ws"
  dockerfile = "Dockerfile"
  platforms  = ["linux/amd64", "linux/arm64"]
  tags       = ["${REGISTRY}/proctoring-ws:${TAG}"]
}

target "cyber-lab" {
  context    = "infra/labs"
  dockerfile = "cyber-range.Dockerfile"
  platforms  = ["linux/amd64"]
  tags       = ["${REGISTRY}/cyber-range:${TAG}"]
}

target "ai-gpu-lab" {
  context    = "infra/labs"
  dockerfile = "ai-gpu.Dockerfile"
  platforms  = ["linux/amd64"]
  tags       = ["${REGISTRY}/ai-gpu-lab:${TAG}"]
}
